/**
 * HexBound - 5D Multiverse Expansion (v2 Rewrite)
 *
 * The authoritative turn engine for 5D mode.
 *
 * Core rules:
 *  - A global TURN is a full rotation: every player takes a SUB-TURN (0..n-1) in lockstep
 *    on EVERY live timeline before the clock advances.
 *  - Each board rolls its OWN dice. A rolled 7 resolves (robber move + steal) and then
 *    fractures that board's timeline with a configurable probability (splitChance %,
 *    default 50, floored at 20 — a 0% multiverse would just be standard Catan).
 *    No cap on total timelines.
 *  - No hand size limit: a 7 never forces discards in 5D.
 *  - When a player reaches the target VP on a timeline, that timeline FREEZES with that winner.
 *  - Multiverse victory: strictly more than half of ALL timelines frozen with the same winner.
 *  - The active player must complete their sub-turn on every live board before the clock
 *    moves on. A human's boards are NEVER auto-played: the clock waits on them until the
 *    player acts. Only bot boards use stall guards (rescue-wake, then force-skip) so the
 *    lockstep clock can never deadlock on an unresponsive bot.
 */

class MultiverseManager {
    constructor(initialGS, config = {}) {
        this.is5D = true;
        this.config = config;

        // Multiverse-wide event console: every board's log lines are forwarded here (see addTimeline)
        // so the unified view can show one whole-game feed instead of a single board's history.
        this.logs = [];

        this.numPlayers = initialGS.players.length;
        this.humanId = this.detectHumanId(initialGS.players);

        // --- Split probability ---
        // Percentage chance a resolved 7 fractures its timeline. Floored so a 0%
        // multiverse (which is just standard Catan) can't be selected.
        this.SPLIT_MIN = 20;
        this.SPLIT_MAX = 100;
        this.splitChance = this.clampSplitChance(config.splitChance);

        // --- Bot cross-dimension robber chaos ---
        // Percentage chance a bot, when it would move its robber on a 7, hurls it into a random
        // PAST timeline (a few turns ago) instead of the strategically best target. 0..100.
        this.robberChaos = Math.max(0, Math.min(100, parseInt(config.robberChaos, 10) || 0));

        // --- Timelines ---
        // Timeline record: { id, gs, status, winnerId, row, bornTurn, parentId,
        //                    snapshots: [{turn, vps, leaderIdx, splits, frozen, fullJson}],
        //                    splitsThisTurn }
        this.timelines = [];
        this._nextRow = 0;
        this.stats = { splits: 0, sevens: 0, maxTimelines: 1 };
        this.addTimeline(initialGS, null, 0);

        // --- Global clock ---
        this.turnNumber = 0;          // Current (in-progress) global turn
        this.activePlayerIdx = 0;     // Current sub-turn player
        this.pendingIds = new Set();  // Live timeline ids still owing the current sub-turn
        this.awaitingPlayStart = true; // INITIAL phase runs on the single board normally
        this.finished = false;
        this.champion = null;

        // --- Cross-dimension robber teleport ---
        // null, or { sourceTlId, pendingTargetTlId, pastFork:boolean }
        this.robberTeleport = null;

        // --- View pointers ---
        this.activeTimelineId = 0;
        this.activeTurnIdx = -1;      // -1 = LIVE, otherwise index into tl.snapshots

        // --- Stall proofing ---
        this.subDeadlines = new Map(); // tlId -> { due, rescued }
        this.advanceScheduled = false;
        this.lastTickTime = 0;

        // Timing constants (ms, virtual clock aware). Humans are never auto-played,
        // so only bot stall-protection timers remain here.
        this.BOT_DEADLINE = 12000;    // rescue wake for stuck bot boards
        this.BOT_HARD = 24000;        // force-skip stuck bot boards
        this.FULL_KEEP = 10;          // full-state snapshots kept per timeline
    }

    // Virtual-clock support so headless sims can run time fast
    now() {
        return (typeof MV_CLOCK === 'function') ? MV_CLOCK() : Date.now();
    }

    clampSplitChance(v) {
        let n = Math.round(Number(v));
        if (!Number.isFinite(n)) n = 50;
        return Math.max(this.SPLIT_MIN, Math.min(this.SPLIT_MAX, n));
    }

    // Live-tunable from the UI ( floored like at construction )
    setSplitChance(v) {
        this.splitChance = this.clampSplitChance(v);
        this.config.splitChance = this.splitChance;
        return this.splitChance;
    }

    detectHumanId(players) {
        const anyHuman = players.some(p => !p.isBot);
        if (!anyHuman) return null;
        const lid = (typeof gameSync !== 'undefined') ? gameSync.localPlayerId : null;
        if (lid === null || lid === undefined || !players[lid] || players[lid].isBot) {
            const idx = players.findIndex(p => !p.isBot);
            return idx === -1 ? null : players[idx].id;
        }
        return lid;
    }

    addTimeline(gs, parentId, bornTurn, turnLag = 0) {
        const id = this.timelines.length;
        gs.timelineId = id;
        gs.pendingSplit = false;
        gs.isDone = false;
        gs.isHistorical = false;
        // Mirror every board's log line into the whole-game console. Clones start unwrapped, so each
        // timeline is wrapped once here (the flag is a non-serialized instance property).
        if (!gs._mvLogWrapped) {
            gs._mvLogWrapped = true;
            const origLog = gs.log.bind(gs);
            const mvRef = this;
            gs.log = function (msg) { origLog(msg); mvRef.pushLog(id, msg); };
        }
        const tl = {
            id,
            gs,
            status: 'live',
            winnerId: null,
            row: this._nextRow++,
            bornTurn,
            parentId,
            turnLag,               // >0 = this branch trails the leading edge by N turns
            snapshots: [],
            splitsThisTurn: 0,
            // Largest board radius this branch has ever had. Used only to render history: size-
            // changing combo modes (Expanding grows, Battle Royale shrinks) must draw past/live
            // boards at their true RELATIVE size instead of every node filling the same cell.
            // Fixed-radius modes keep this equal to the constant radius, so the view is unchanged.
            peakRadius: (gs.board && typeof gs.board.radius === 'number') ? gs.board.radius : 0
        };
        this.timelines.push(tl);
        this.stats.maxTimelines = Math.max(this.stats.maxTimelines, this.timelines.length);
        if (this.timelines.length > 15) {
            gs.log(`[5D] The multiverse grows dense: ${this.timelines.length} timelines in existence.`);
        }
        return tl;
    }

    getTimelinesById(id) {
        return this.timelines[id] || null;
    }

    tlByGs(gs) {
        return this.timelines.find(t => t.gs === gs) || null;
    }

    get activeTimeline() {
        return this.getTimelinesById(this.activeTimelineId);
    }

    // The GameState currently displayed (live or historical)
    get activeGS() {
        const tl = this.activeTimeline;
        if (!tl) return null;
        if (this.activeTurnIdx === -1) return tl.gs;
        return this.getSnapshotGS(tl, this.activeTurnIdx);
    }

    liveTimelines() {
        return this.timelines.filter(t => t.status === 'live');
    }

    // The graph column a timeline's LIVE node occupies now. Normal branches use the
    // existing staging (max of the global turn and bornTurn); a trailing branch (from
    // a cross-dimension robber strike on a past board) sits a fixed number of turns
    // behind the leading edge, advancing in lockstep with the global clock.
    frontierTurn(tl) {
        const lag = tl.turnLag || 0;
        if (lag > 0) return this.turnNumber - lag;
        return Math.max(this.turnNumber, tl.bornTurn || 0);
    }

    /* =========================================================
     * CLOCK LIFECYCLE
     * ========================================================= */

    // Called by GameState.finishInitial when the board enters PLAY phase
    startGlobalClock() {
        if (!this.awaitingPlayStart) return;
        this.awaitingPlayStart = false;
        this.turnNumber = 1;
        this.activePlayerIdx = 0;
        const gs = this.timelines[0].gs;
        gs.turnToken++; // Invalidate any pre-clock timers
        gs.log(`[5D] Global clock started: Turn 1, ${gs.players[0].name} to act on all timelines.`);
        this.beginSubTurn();
    }

    beginSubTurn() {
        if (this.finished) return;

        // Point every live board at the active player and clear per-turn residue
        this.liveTimelines().forEach(tl => this.prepBoard(tl));

        // A board is only owed this sub-turn once its birth turn has arrived. Leading splits
        // staged for a future turn (bornTurn = turnNumber + 1) sit out until the clock reaches
        // them; trailing strike branches (bornTurn <= turnNumber) act now.
        this.pendingIds = new Set(this.liveTimelines()
            .filter(tl => this.turnNumber >= (tl.bornTurn || 0))
            .map(tl => tl.id));
        this.subDeadlines.clear();
        this.timelines.forEach(t => { t.splitsThisTurn = 0; });

        // Return the view to LIVE if we were scrubbing history
        if (this.activeTurnIdx !== -1) {
            this.switchTimeline(this.activeTimelineId, -1);
        }

        const actor = this.timelines[0].gs.players[this.activePlayerIdx];
        this.timelines[0].gs.log(`[5D] Turn ${this.turnNumber}: ${actor.name} acts on ${this.pendingIds.size} timeline(s).`);

        if (this.humanId !== null && actor.id === this.humanId) {
            // Human sub-turn: show the first board that still needs action
            this.gotoNextPendingBoard(false);
        } else {
            // Bot sub-turn: wake every live board in parallel, staggered slightly
            this.pendingIds.forEach(id => this.wakeBotBoard(id, 300 + Math.random() * 700));
        }

        this.updateHud();
        this.refreshTimelineUI();
    }

    prepBoard(tl) {
        const gs = tl.gs;
        gs.turnToken++;             // Invalidate stale timers from the previous sub-turn
        gs.currentPlayerIdx = this.activePlayerIdx;
        gs.hasRolled = false;
        gs.playedDevCardThisTurn = false;
        gs.aiTradeAttempts = 0;
        gs.movingRobber = false;
        gs.selectedRobberIdx = null;
        gs.waitingToPickVictim = false;
        gs.waitingForDiscards = []; // No hand limit in 5D - never used
        gs.pendingSplit = false;
        gs.pendingIncomingRobber = false;
        gs._forceSplit = false;
        gs.isDone = false;
        // Drop leftover trades directly (gs.clearTrade() would resume AI chains)
        if (gs.tradeTimer) clearInterval(gs.tradeTimer);
        gs.activeTrade = null;
        gs.tradeTimer = null;
    }

    wakeBotBoard(tlId, delay) {
        const tl = this.getTimelinesById(tlId);
        if (!tl || tl.status !== 'live') return;
        const gs = tl.gs;
        const token = gs.turnToken;
        const expectedPlayer = this.activePlayerIdx;
        setTimeout(() => {
            if (this.finished) return;
            if (gs.turnToken !== token || !this.pendingIds.has(tlId)) return;
            if (gs.currentPlayerIdx !== expectedPlayer || gs.winner) return;
            if (!gs.hasRolled) gs.aiTurn();
            else gs.aiContinueTurn();
        }, delay);
    }

    // A board finished its share of the current sub-turn
    completeSubTurn(timelineId) {
        if (this.finished || this.awaitingPlayStart) return;
        if (!this.pendingIds.has(timelineId)) return;

        this.pendingIds.delete(timelineId);
        this.subDeadlines.delete(timelineId);

        const tl = this.getTimelinesById(timelineId);
        if (tl) tl.gs.log(`[5D] Timeline ${timelineId} resolved for ${tl.gs.players[this.activePlayerIdx].name}.`);

        if (this.pendingIds.size === 0) {
            this.scheduleAdvance();
        } else if (this.isHumanSubTurn() && !this.pendingIds.has(this.activeTimelineId)) {
            // Jump the human to a board that still needs them
            this.gotoNextPendingBoard(true);
        }

        this.updateHud();
        this.refreshTimelineUI();
    }

    isHumanSubTurn() {
        if (this.humanId === null) return false;
        const actor = this.timelines[0].gs.players[this.activePlayerIdx];
        return actor && actor.id === this.humanId && !actor.isBot;
    }

    scheduleAdvance() {
        if (this.advanceScheduled || this.finished) return;
        this.advanceScheduled = true;
        setTimeout(() => {
            this.advanceScheduled = false;
            if (this.finished || this.awaitingPlayStart) return;
            if (this.pendingIds.size === 0) this.advanceClock();
        }, 900);
    }

    advanceClock() {
        this.activePlayerIdx++;
        if (this.activePlayerIdx < this.numPlayers) {
            this.beginSubTurn();
            return;
        }

        // Full rotation done. Snapshot every live timeline FIRST (recording the turn that just
        // ended at the board size it was actually PLAYED at), then run the inner-mode board
        // lifecycle (BR shrink / Expanding grow) so the size change belongs to the NEXT turn.
        // Growing before the snapshot made the ending turn's node match the grown live node, so
        // every board appeared to change size together instead of showing a size history.
        this.activePlayerIdx = 0;
        this.liveTimelines().forEach(tl => {
            tl.gs.rotations++;
            tl.gs.totalTurns++;
            if (tl.status === 'live') this.captureSnapshot(tl, false);
            if (tl.gs.phase === 'PLAY' && typeof tl.gs.onMultiverseRotation === 'function') {
                tl.gs.onMultiverseRotation(); // grow/shrink for next turn; may freeze this timeline
            }
            // Track the branch's largest board so the multiverse view can render every node at its
            // true relative size (Expanding grows up to this, Battle Royale shrinks away from it).
            if (tl.gs.board && typeof tl.gs.board.radius === 'number') {
                tl.peakRadius = Math.max(tl.peakRadius || 0, tl.gs.board.radius);
            }
        });
        this.turnNumber++;
        this.evaluateChampion();
        if (!this.finished) this.beginSubTurn();
    }

    captureSnapshot(tl, frozen) {
        const gs = tl.gs;
        // A newborn timeline is staged for the NEXT turn: skip recording its birth turn so
        // its history (and branch node) begin at bornTurn, keeping it out of the current column.
        if (!frozen && tl.parentId != null && this.turnNumber < tl.bornTurn) return;
        const lag = tl.turnLag || 0;
        const snapTurn = this.turnNumber - lag;
        const vps = gs.players.map(p => p.victoryPoints || 0);
        let leaderIdx = 0;
        vps.forEach((v, i) => { if (v > vps[leaderIdx]) leaderIdx = i; });

        const snap = {
            turn: snapTurn,
            vps,
            leaderIdx,
            splits: tl.splitsThisTurn,
            frozen: !!frozen,
            winnerId: tl.winnerId,
            fullJson: JSON.parse(JSON.stringify(gs.toJSON()))
        };
        // A capture for a turn we already recorded supersedes that record instead of adding a
        // second node at the same column. This happens when the ended-turn snapshot is taken and
        // the very next board lifecycle freezes this timeline (the frozen state is the definitive
        // record of that turn), so it must not leave a duplicate.
        const last = tl.snapshots[tl.snapshots.length - 1];
        if (last && last.turn === snapTurn) {
            Object.assign(last, snap);
            last._viewGS = null;
        } else {
            tl.snapshots.push(snap);
        }
        if (tl.snapshots.length > 100) tl.snapshots.shift(); // Hard memory guard for very long games

        // Keep full state only for the last FULL_KEEP turns; older turns stay as mini-records
        for (let i = 0; i < tl.snapshots.length - this.FULL_KEEP; i++) {
            tl.snapshots[i].fullJson = null;
            tl.snapshots[i]._viewGS = null;
        }
    }

    /* =========================================================
     * SEVEN HANDLING + SPLITTING
     * ========================================================= */

    // A rolled 7 finished resolving (robber moved + stolen). Fracture reality by chance.
    // guaranteed=true (cross-dimension robber strike) always splits, skipping the roll.
    onSevenResolved(gs, guaranteed) {
        if (this.finished || !gs.pendingSplit) return;
        gs.pendingSplit = false;
        const tl = this.tlByGs(gs);
        if (!tl || tl.status !== 'live') return;
        if (gs.isHistorical) return;
        this.stats.sevens++; // every resolved 7 counts, split or not
        if (!guaranteed && Math.random() * 100 >= this.splitChance) {
            gs.log(`[5D] The 7 echoes through T${tl.id} — the timeline holds (${this.splitChance}% fracture roll).`);
            this.updateHud();
            return;
        }
        this.splitTimeline(tl);
    }

    splitTimeline(tl, opts = {}) {
        const src = tl.gs;
        this.stats.splits++;
        tl.splitsThisTurn++;

        // Normal: clone the live source and stage one column after the SOURCE's current
        // position. For a leading board that is turnNumber + 1 (staged ahead, lag 0); for a
        // split that happens ON a trailing branch (a strike on an older board) the child stays
        // one column past that older board and keeps lagging the same distance.
        // Past fork (cross-dimension strike on a history snapshot): clone that snapshot and
        // stage one turn ahead of it, so the new branch trails the leading edge.
        let baseJson, bornTurn, turnLag = 0;
        if (opts.fromSnapIdx != null) {
            const snap = tl.snapshots[opts.fromSnapIdx];
            if (!snap || !snap.fullJson) {
                src.log(`[5D] That far past survives only as a summary — no timeline to fracture.`);
                return null;
            }
            baseJson = JSON.parse(JSON.stringify(snap.fullJson));
            const fromTurn = (opts.fromTurn != null) ? opts.fromTurn : snap.turn;
            bornTurn = fromTurn + 1;
            turnLag = this.turnNumber - bornTurn;   // >= 0: a trailing branch
        } else {
            baseJson = JSON.parse(JSON.stringify(src.toJSON()));
            bornTurn = this.frontierTurn(tl) + 1;
            turnLag = Math.max(0, this.turnNumber - bornTurn);   // 0 = leading (staged ahead), >0 = trailing
        }

        const childGS = GameState.fromJSON(baseJson);
        childGS.gameId = src.gameId + "_split_" + this.timelines.length;
        childGS.pendingSplit = false;
        childGS.hasRolled = true;
        childGS.dice = [...src.dice];
        childGS.waitingToPickVictim = false;
        childGS.movingRobber = false;
        // A trailing branch acts in the CURRENT sub-turn, so point it at the active player
        // (its snapshot base may be from a different player's historical turn).
        if (turnLag > 0 && !this.awaitingPlayStart) childGS.currentPlayerIdx = this.activePlayerIdx;
        childGS.log(`[5D] Timeline split from T${tl.id} at Turn ${this.turnNumber} (a 7 tore reality).`);
        src.log(`[5D] Timeline ${tl.id} fractured into T${this.timelines.length}!`);

        const child = this.addTimeline(childGS, tl.id, bornTurn, turnLag);

        // Only boards whose birth turn has arrived are owed the CURRENT sub-turn. A leading
        // split (bornTurn = turnNumber + 1) is created for the NEXT turn, so it must not be
        // playable now — it joins pendingIds naturally at the next beginSubTurn. A trailing
        // branch from a strike on an older board (bornTurn <= turnNumber) acts this very turn.
        const dueNow = this.turnNumber >= bornTurn;
        if (dueNow && !this.awaitingPlayStart && !this.finished) {
            this.pendingIds.add(child.id);
            if (this.isHumanSubTurn()) {
                showToast(`🌌 A new timeline (${child.id}) demands attention!`, "info");
                if (!this.pendingIds.has(this.activeTimelineId) || this.activeTurnIdx !== -1) {
                    this.gotoNextPendingBoard(false);
                }
            } else {
                this.wakeBotBoard(child.id, 900 + Math.random() * 600);
            }
        }

        this.cancelAdvanceIfPending();
        this.updateHud();
        this.refreshTimelineUI();
        return child;
    }

    cancelAdvanceIfPending() {
        // A split re-opened the sub-turn; the scheduled advance must re-check pendingIds
        // (scheduleAdvance's callback already re-checks, so nothing to unwind here).
    }

    /* =========================================================
     * FREEZING + CHAMPION
     * ========================================================= */

    // Called from GameState.checkWinner on a 5D board: freeze solved timelines.
    // The board's INNER mode decides what "solved" means: a Battle Royale combo freezes once a
    // survivor reaches the shrunken center (or is last standing); otherwise a player hitting the
    // VP target crystallizes it. 5D's own rules (no discards, no dev cards) still wrap everything.
    onBoardVictory(gs) {
        const tl = this.tlByGs(gs);
        if (!tl || tl.status !== 'live') return;

        const gm = gs.gameMode;
        const hasBR = (typeof isBRMode === 'function') ? isBRMode(gm) : (gm === MODE.BR);
        let winner = null;
        let why = '';

        if (hasBR) {
            if (gs.board.radius <= 2) {
                winner = gs.players.find(p => p.id !== -1 && !p.isEliminated &&
                    ([...p.settlements, ...p.cities].some(vk => gs.board.getVertexRing(vk) <= 2)));
                if (winner) why = 'seizes the Center';
            }
            if (!winner) {
                const active = gs.players.filter(p => p.id !== -1 && !p.isEliminated);
                if (active.length === 1 && gs.phase === 'PLAY') { winner = active[0]; why = 'outlasts everyone'; }
            }
        } else {
            winner = gs.players.find(p => p.id !== -1 && !p.isEliminated && (p.victoryPoints || 0) >= gs.targetScore);
            if (winner) why = `reaches ${gs.targetScore} VP`;
        }
        if (!winner) return;

        tl.status = 'frozen';
        tl.winnerId = winner.id;
        tl.frozenTurn = this.turnNumber;
        gs.log(`🌌 Timeline ${tl.id} CRYSTALLIZES: ${winner.name} ${why}!`);
        showToast(`⚡ Timeline ${tl.id} frozen — ${winner.name} won it!`, "success");
        this.captureSnapshot(tl, true);

        this.pendingIds.delete(tl.id);
        this.subDeadlines.delete(tl.id);
        if (this.pendingIds.size === 0 && !this.awaitingPlayStart && !this.finished) {
            this.scheduleAdvance();
        }

        this.evaluateChampion();
        this.updateHud();
        this.refreshTimelineUI();
    }

    evaluateChampion() {
        if (this.finished) return;
        const counts = {};
        let frozenTotal = 0;
        this.timelines.forEach(tl => {
            if (tl.status === 'frozen' && tl.winnerId !== null) {
                counts[tl.winnerId] = (counts[tl.winnerId] || 0) + 1;
                frozenTotal++;
            }
        });
        const total = this.timelines.length;
        const champId = Object.keys(counts).find(id => counts[id] > total / 2);
        if (champId === undefined) return;

        const winnerId = parseInt(champId, 10);
        const refGS = this.timelines[0].gs;
        const champion = refGS.players.find(p => p.id === winnerId);
        if (!champion) return;

        this.finished = true;
        this.champion = champion;
        refGS.log(`🌌 THE MULTIVERSE HAS A MASTER: ${champion.name} controls ${counts[champId]}/${total} timelines!`);

        // Mark the champion on every timeline's state so any viewed board shows the result
        this.timelines.forEach(tl => {
            if (!tl.gs.winner) {
                const p = tl.gs.players.find(pl => pl.id === winnerId);
                if (p) tl.gs.winner = p;
            }
        });
        showToast(`🏆 ${champion.name} conquers the Multiverse!`, "success");
    }

    // Append a whole-game console line (also mirrored from each board's own gs.log via addTimeline).
    pushLog(tlId, msg) {
        if (!Array.isArray(this.logs)) this.logs = [];
        this.logs.push({ turn: this.turnNumber, tl: tlId, msg: String(msg) });
        if (this.logs.length > 240) this.logs.splice(0, this.logs.length - 240);
    }

    // Whole-multiverse standings: aggregate every timeline, not just the focused board.
    // won = frozen timelines a player solved; leading = live boards they currently top;
    // bestVP/bestTl = the single board where they are closest to a win (with that board's target).
    leaderboard() {
        const base = this.timelines[0] ? this.timelines[0].gs.players : [];
        const rows = (base || []).map(p => ({
            id: p.id, name: p.name, color: p.color, isBot: !!p.isBot,
            won: 0, leading: 0, bestVP: -1, bestTl: null, target: 10,
            liveBoards: 0, sumVP: 0, structures: 0, resources: 0
        }));
        this.timelines.forEach(tl => {
            if (tl.status === 'frozen' && tl.winnerId !== null && rows[tl.winnerId]) rows[tl.winnerId].won++;
            const gs = tl.gs;
            const target = gs.targetScore || 10;
            let maxVp = -1, maxId = null;
            gs.players.forEach((p, i) => {
                if (!rows[i]) return;
                const setN = p.settlements ? p.settlements.length : 0;
                const cityN = p.cities ? p.cities.length : 0;
                const vp = setN + cityN * 2
                    + (gs.longestRoadHolderId === p.id ? 2 : 0)
                    + (gs.largestArmyHolderId === p.id ? 2 : 0);
                rows[i].structures += setN + cityN;
                rows[i].resources += Object.values(p.resources || {}).reduce((a, b) => a + b, 0);
                if (tl.status === 'live') {
                    rows[i].liveBoards++;
                    rows[i].sumVP += vp;
                    if (vp > rows[i].bestVP) { rows[i].bestVP = vp; rows[i].bestTl = tl.id; rows[i].target = target; }
                    if (vp > maxVp) { maxVp = vp; maxId = i; }
                }
            });
            if (tl.status === 'live' && maxId !== null) rows[maxId].leading++;
        });
        rows.forEach(r => { if (r.bestVP < 0) r.bestVP = 0; });
        rows.sort((a, b) => (b.won - a.won) || (b.leading - a.leading) || (b.bestVP - a.bestVP) || (b.sumVP - a.sumVP));
        return rows;
    }

    winCounts() {
        const counts = {};
        this.timelines.forEach(tl => {
            if (tl.status === 'frozen' && tl.winnerId !== null) {
                counts[tl.winnerId] = (counts[tl.winnerId] || 0) + 1;
            }
        });
        return counts;
    }

    majorityNeeded() {
        return Math.floor(this.timelines.length / 2) + 1;
    }

    /* =========================================================
     * VIEW SWITCHING / HISTORY
     * ========================================================= */

    getSnapshotGS(tl, snapIdx) {
        const snap = tl.snapshots[snapIdx];
        if (!snap) return null;
        if (snap._viewGS) return snap._viewGS;
        if (!snap.fullJson) return null; // Pruned to a mini-record
        const viewGS = GameState.fromJSON(JSON.parse(JSON.stringify(snap.fullJson)));
        viewGS.isHistorical = true;
        viewGS.timelineId = tl.id;
        snap._viewGS = viewGS;
        return viewGS;
    }

    // turnIdx: -1 for LIVE, otherwise a snapshot index within the timeline
    switchTimeline(tlId, turnIdx = -1) {
        const tl = this.getTimelinesById(tlId);
        if (!tl) return false;

        let viewedGS = null;
        if (turnIdx === -1 || turnIdx >= tl.snapshots.length) {
            if (tl.status !== 'live' && tl.snapshots.length > 0) {
                // Frozen timelines only offer historical views at their last snapshot
                turnIdx = tl.snapshots.length - 1;
                viewedGS = this.getSnapshotGS(tl, turnIdx);
            } else {
                turnIdx = -1;
                viewedGS = tl.gs;
            }
        } else {
            viewedGS = this.getSnapshotGS(tl, turnIdx);
            if (!viewedGS) {
                showToast("That far-past turn survives only as a summary. Move closer to the present.", "warning");
                return false;
            }
        }

        this.activeTimelineId = tlId;
        this.activeTurnIdx = turnIdx;
        viewedGS.isHistorical = (turnIdx !== -1);

        window.gs = viewedGS;
        window.board = viewedGS.board;
        if (window.ren) window.ren.board = viewedGS.board;
        if (window.inp) {
            window.inp.board = viewedGS.board;
            window.inp.gs = viewedGS;
        }

        if (!viewedGS.isHistorical) this.rearmHumanUI(viewedGS);
        this.updateHud();
        this.refreshTimelineUI();
        return true;
    }

    // When the human lands on a board mid-action, re-arm the matching UI
    rearmHumanUI(gs) {
        if (gs.phase !== 'PLAY' || gs.winner) return;
        if (gs.currentPlayer.isBot) return;
        if (typeof setupRobberUI !== 'function') return;

        if (gs.waitingToPickVictim) {
            const robberIdx = gs.selectedRobberIdx || 0;
            const newHex = gs.board.hexes.get(gs.robberHexIds[robberIdx]);
            if (newHex) {
                const victims = [];
                newHex.vertices.forEach(vk => {
                    const v = gs.board.getVertex(vk);
                    if (v && v.ownerId !== null && v.ownerId !== gs.currentPlayerIdx) {
                        const victim = gs.players[v.ownerId];
                        const totalRes = Object.values(victim.resources).reduce((a, b) => a + b, 0);
                        if (totalRes > 0 && !victims.includes(victim)) victims.push(victim);
                    }
                });
                if (victims.length > 0) setupRobberUI(victims);
                else gs.waitingToPickVictim = false;
            }
        }
    }

    gotoNextPendingBoard(toast) {
        const pending = this.pendingList();
        if (pending.length === 0) return false;
        // Prefer a pending board we are not already on
        let target = pending.find(tl => tl.id !== this.activeTimelineId) || pending[0];
        this.switchTimeline(target.id, -1);
        if (toast) {
            showToast(`Timeline ${target.id} awaits your move (${pending.length} pending).`, "info");
        }
        return true;
    }

    pendingList() {
        return this.liveTimelines().filter(tl => this.pendingIds.has(tl.id));
    }

    /* =========================================================
     * NAVIGATION (keyboard + arrows)
     * ========================================================= */

    getNavigation() {
        const tl = this.activeTimeline;
        const res = { prevTurn: false, nextTurn: false, goLive: false, parent: -1, child: -1, pendingCount: this.pendingIds.size };
        if (!tl) return res;

        if (this.activeTurnIdx === -1) {
            // Viewing LIVE: can scrub back into snapshots
            if (tl.snapshots.length > 0) res.prevTurn = tl.snapshots.length - 1;
        } else {
            if (this.activeTurnIdx > 0) res.prevTurn = this.activeTurnIdx - 1;
            if (this.activeTurnIdx < tl.snapshots.length - 1) res.nextTurn = this.activeTurnIdx + 1;
            else res.goLive = true; // Right at the newest snapshot returns to LIVE
        }

        if (tl.parentId !== null) res.parent = tl.parentId;
        const kid = this.timelines.find(t => t.parentId === tl.id);
        if (kid) res.child = kid.id;
        return res;
    }

    navPrevTurn() {
        const nav = this.getNavigation();
        if (nav.prevTurn !== false) this.switchTimeline(this.activeTimelineId, nav.prevTurn);
    }

    navNextTurn() {
        const nav = this.getNavigation();
        if (nav.nextTurn !== false) this.switchTimeline(this.activeTimelineId, nav.nextTurn);
        else if (nav.goLive) this.switchTimeline(this.activeTimelineId, -1);
    }

    navParent() {
        const nav = this.getNavigation();
        if (nav.parent !== -1) this.switchTimeline(nav.parent, -1);
    }

    navChild() {
        const nav = this.getNavigation();
        if (nav.child !== -1) this.switchTimeline(nav.child, -1);
    }

    // Up/down: hop between timelines (live views), wrapping around
    navTimeline(delta) {
        if (this.timelines.length === 0) return;
        let idx = this.timelines.findIndex(t => t.id === this.activeTimelineId);
        idx = (idx + delta + this.timelines.length) % this.timelines.length;
        this.switchTimeline(this.timelines[idx].id, -1);
    }

    /* =========================================================
     * TURN GATING (button enable logic)
     * ========================================================= */

    isBoardPending() {
        const tl = this.activeTimeline;
        return !!(tl && tl.status === 'live' && this.activeTurnIdx === -1 && this.pendingIds.has(tl.id));
    }

    canCompleteCurrentBoard() {
        if (this.finished || this.awaitingPlayStart) return false;
        if (!this.isBoardPending()) return false;
        if (!this.isHumanSubTurn()) return false;
        const gs = this.activeTimeline.gs;
        const inRobberActions = gs.movingRobber || gs.waitingToPickVictim;
        const inTradeActions = gs.activeTrade !== null || (typeof isTradingWithBank !== 'undefined' && isTradingWithBank);
        return gs.hasRolled && !inRobberActions && !inTradeActions && gs.pendingRoads === 0;
    }

    // Legacy API shim (endBtn used to call endGlobalTurn)
    endGlobalTurn() {
        const tl = this.activeTimeline;
        if (tl && this.canCompleteCurrentBoard()) {
            this.completeSubTurn(tl.id);
        }
    }

    /* --------- MASTER roll / end (bottom-bar buttons act on every pending board) --------- */

    _boardNeedsRoll(gs) {
        return !gs.hasRolled && !gs.movingRobber && !gs.waitingToPickVictim &&
            !gs.winner && gs.phase === 'PLAY';
    }

    _boardReadyToEnd(gs) {
        const inRobberActions = gs.movingRobber || gs.waitingToPickVictim;
        const inTradeActions = gs.activeTrade !== null || (typeof isTradingWithBank !== 'undefined' && isTradingWithBank);
        return gs.hasRolled && !gs.winner && !inRobberActions && !inTradeActions &&
            gs.pendingRoads === 0 && gs.phase === 'PLAY';
    }

    // True while the human owes at least one roll on a pending board.
    canRollAny() {
        if (this.finished || this.awaitingPlayStart || !this.isHumanSubTurn()) return false;
        return this.pendingList().some(tl => this._boardNeedsRoll(tl.gs));
    }

    // True while at least one pending board can be finished right now.
    canEndAny() {
        if (this.finished || this.awaitingPlayStart || !this.isHumanSubTurn()) return false;
        return this.pendingList().some(tl => this._boardReadyToEnd(tl.gs));
    }

    // Roll the dice on every pending board that still needs it. Newborn boards from a
    // 7-split arrive with hasRolled=true, so they are intentionally left for per-board play.
    rollAllPending() {
        if (this.finished || this.awaitingPlayStart || !this.isHumanSubTurn()) return 0;
        let rolled = 0;
        this.pendingList().forEach(tl => {           // pendingList() is a stable snapshot
            if (this._boardNeedsRoll(tl.gs)) { tl.gs.rollDice(); rolled++; }
        });
        this.updateHud();
        this.refreshTimelineUI();
        return rolled;
    }

    // Finish every pending board that is ready, leaving boards that still need a
    // robber / discard / trade interaction for the per-board controls.
    completeAllPending() {
        if (this.finished || this.awaitingPlayStart || !this.isHumanSubTurn()) return 0;
        const ready = this.pendingList().filter(tl => this._boardReadyToEnd(tl.gs));
        ready.forEach(tl => this.completeSubTurn(tl.id));
        return ready.length;
    }

    /* --------- CROSS-DIMENSION ROBBER (the 5th dimension) --------- */

    isRobberTeleport() { return !!this.robberTeleport; }

    // Lift the robber off the board that just rolled a 7 (source) and enter target mode.
    beginRobberTeleport() {
        if (this.finished || this.awaitingPlayStart || !this.isHumanSubTurn()) return false;
        const A = this.activeTimeline;
        if (!A || A.status !== 'live') return false;
        const gs = A.gs;
        if (!gs.movingRobber && !gs.pendingSplit) return false;
        gs.movingRobber = false;
        gs.selectedRobberIdx = null;
        gs.pendingSplit = false;   // the source will NOT split this turn
        gs._forceSplit = false;
        gs.removeRobberFromBoard();
        this.robberTeleport = { sourceTlId: A.id, pendingTargetTlId: null, pastFork: false };
        showToast('🕵️ Pick a timeline to strike with the robber.', "info");
        this.updateHud();
        return true;
    }

    // Pick a full-view board to receive the robber. Live targets defer the fork to commit;
    // a past snapshot forks a trailing branch now, then waits for the robber hex.
    chooseRobberTarget(tlId, snapIdx) {
        if (!this.robberTeleport) return false;
        const target = this.getTimelinesById(tlId);
        if (!target) return false;
        if (tlId === this.robberTeleport.sourceTlId) return false; // not the source

        let pendTl;
        let pastFork = false;
        if (snapIdx != null && snapIdx >= 0) {
            const snap = target.snapshots[snapIdx];
            if (!snap || !snap.fullJson) {
                showToast('That far past is only a summary — pick a nearer turn or a live board.', "warning");
                return false;
            }
            const child = this.splitTimeline(target, { fromSnapIdx: snapIdx, fromTurn: snap.turn, guaranteed: true });
            if (!child) return false;
            pendTl = child;
            pastFork = true;
        } else {
            pendTl = target;
        }

        // Clear any earlier pending target selection.
        if (this.robberTeleport.pendingTargetTlId != null) {
            const prev = this.getTimelinesById(this.robberTeleport.pendingTargetTlId);
            if (prev) prev.gs.pendingIncomingRobber = false;
        }

        pendTl.gs.pendingIncomingRobber = true;
        this.robberTeleport.pendingTargetTlId = pendTl.id;
        this.robberTeleport.pastFork = pastFork;
        // Focus the target so the player can click a hex to drop the robber.
        this.switchTimeline(pendTl.id, -1);
        showToast(`Place the incoming robber on timeline ${pendTl.id}.`, "info");
        this.updateHud();
        this.refreshTimelineUI();
        return true;
    }

    // Drop the robber on a hex of the pending target, steal, and split (live targets split now).
    commitRobberTeleport(hexId) {
        if (!this.robberTeleport) return false;
        const target = this.getTimelinesById(this.robberTeleport.pendingTargetTlId);
        if (!target) { this.robberTeleport = null; return false; }
        const gs = target.gs;
        if (this.robberTeleport.pastFork) {
            gs.pendingSplit = false;   // the branch was already forked by the strike
            gs._forceSplit = false;
        } else {
            gs.pendingSplit = true;    // live target splits once the robbery resolves
            gs._forceSplit = true;
        }
        gs.pendingIncomingRobber = false;
        this.robberTeleport = null;
        gs.placeIncomingRobber(hexId);
        this.updateHud();
        this.refreshTimelineUI();
        return true;
    }

    // Abandon target selection. Only safe before a target is committed to (a past fork
    // has already created a branch and must be played out).
    cancelRobberTeleport() {
        if (!this.robberTeleport) return false;
        if (this.robberTeleport.pastFork) return false;
        if (this.robberTeleport.pendingTargetTlId != null) {
            const prev = this.getTimelinesById(this.robberTeleport.pendingTargetTlId);
            if (prev) prev.gs.pendingIncomingRobber = false;
        }
        this.robberTeleport = null;
        this.updateHud();
        return true;
    }

    // Bot cross-dimension strike: same rules as a human strike (source keeps no robber and does
    // NOT split; the destination gets the robber, steals, and is the board that guaranteed-splits)
    // but driven without the human target-mode state machine. `plan` = { targetTlId, snapIdx }
    // where snapIdx >= 0 forks a trailing branch off that past snapshot, and -1 strikes the live
    // board. `hexPicker(gs)` returns the destination hex on the RECEIVING board. Returns true on
    // success; false means the caller should fall back to a normal local robber move.
    botRobberStrike(srcGS, plan, hexPicker) {
        if (this.finished || this.awaitingPlayStart) return false;
        if (this.robberTeleport) return false;                 // a human strike is mid-flight
        const A = this.tlByGs(srcGS);
        if (!A || A.status !== 'live') return false;
        if (!srcGS.robberHexIds || srcGS.robberHexIds.length === 0) return false;
        if (!srcGS.pendingSplit && !srcGS.movingRobber) return false;
        const target = this.getTimelinesById(plan && plan.targetTlId);
        if (!target || target.id === A.id) return false;

        const isPast = !!(plan && plan.snapIdx != null && plan.snapIdx >= 0);
        if (!isPast && target.status !== 'live') return false;         // live strikes need a live board
        const snap = isPast ? target.snapshots[plan.snapIdx] : null;
        if (isPast && (!snap || !snap.fullJson)) return false;          // past strike needs the full state (target may be frozen)

        // 1. The source sends its robber away and stays whole this turn.
        srcGS.movingRobber = false;
        srcGS.selectedRobberIdx = null;
        srcGS.pendingSplit = false;
        srcGS._forceSplit = false;
        srcGS.removeRobberFromBoard();

        // 2. Resolve the board that will actually receive the robber.
        let recvGS;
        if (isPast) {
            const child = this.splitTimeline(target, { fromSnapIdx: plan.snapIdx, fromTurn: snap.turn, guaranteed: true });
            if (!child) return true;                            // robber already committed; accept
            recvGS = child.gs;
            recvGS.pendingSplit = false;                        // the fork IS this strike's split
            recvGS._forceSplit = false;
            srcGS.log(`[5D] ${srcGS.currentPlayer.name} hurled the robber into the past of timeline ${target.id}.`);
        } else {
            recvGS = target.gs;
            recvGS.pendingSplit = true;                         // live target splits once the robbery resolves
            recvGS._forceSplit = true;
            srcGS.log(`[5D] ${srcGS.currentPlayer.name} hurled the robber across to timeline ${target.id}.`);
        }
        recvGS.pendingIncomingRobber = false;

        // 3. Drop the robber on the best (or a fallback) hex of the receiving board, then steal + split.
        let hexId = (typeof hexPicker === 'function') ? hexPicker(recvGS) : null;
        if (hexId == null || !recvGS.board.hexes.has(hexId) || recvGS.robberHexIds.includes(hexId)) {
            hexId = null;
            for (const k of recvGS.board.hexes.keys()) {
                if (!recvGS.robberHexIds.includes(k)) { hexId = k; break; }
            }
        }
        if (hexId != null) recvGS.placeIncomingRobber(hexId);

        if (typeof showToast === 'function') showToast(`🕵️ ${srcGS.currentPlayer.name} struck across the multiverse!`, "info");
        this.updateHud();
        this.refreshTimelineUI();
        return true;
    }

    /* =========================================================
     * TICKER (called from the render loop every frame)
     * ========================================================= */

    update() {
        const now = this.now();
        if (now - this.lastTickTime < 200) return;
        this.lastTickTime = now;

        // Detect the end of the INITIAL phase
        if (this.awaitingPlayStart) {
            const gs = this.timelines[0].gs;
            this.updateHud();
            if (gs.phase === 'PLAY') this.startGlobalClock();
            return;
        }
        if (this.finished) return;

        this.enforceDeadlines(now);
        this.updateHud();
    }

    enforceDeadlines(now) {
        // A human's sub-turn is never auto-played: the global clock waits on those
        // boards indefinitely until the player acts. Only bot boards get stall timers.
        if (this.isHumanSubTurn()) return;

        this.pendingIds.forEach(id => {
            const tl = this.getTimelinesById(id);
            if (!tl || tl.status !== 'live') { this.pendingIds.delete(id); return; }
            const gs = tl.gs;

            let entry = this.subDeadlines.get(id);
            if (!entry) {
                entry = { due: now + this.BOT_DEADLINE, rescued: false };
                this.subDeadlines.set(id, entry);
                return;
            }

            if (now < entry.due) return;

            if (!entry.rescued) {
                // First expiry: rescue-wake the bot on this board
                entry.rescued = true;
                entry.due = now + this.BOT_DEADLINE;
                gs.log(`[5D] Timeline ${id} felt a temporal nudge.`);
                if (!gs.hasRolled) gs.aiTurn();
                else gs.aiContinueTurn();
            } else {
                // Second expiry: force-skip so the clock never deadlocks
                gs.log(`[5D] Timeline ${id} collapsed under its own inertia (auto-skipped).`);
                this.subDeadlines.delete(id);
                this.completeSubTurn(id);
            }
        });
    }

    /* =========================================================
     * HUD / UI glue
     * ========================================================= */

    updateHud() {
        if (typeof updateMultiverseHud === 'function') updateMultiverseHud(this);
    }

    refreshTimelineUI() {
        if (typeof updateTimelineTreeUI === 'function') updateTimelineTreeUI();
    }
}
