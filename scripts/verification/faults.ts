// Deliberate mistakes for plant.ts. Each `from` must occur exactly once.
export const FAULTS: { name: string; file: string; from: string; to: string }[] = [
  { name: 'lower bound keeps its sign', file: 'compile/compile.ts', from: 'weight: 0 - min', to: 'weight: min' },
  { name: 'upper bound points the wrong way', file: 'compile/compile.ts', from: 'edges.push({ from, to, weight: max', to: 'edges.push({ from: to, to: from, weight: max' },
  { name: 'known time negated', file: 'domain/relations.ts', from: 'min: relation.time, max: relation.time', to: 'min: -relation.time, max: -relation.time' },
  { name: '"before" allows the reverse', file: 'domain/relations.ts', from: 'target: relation.second, min: 1', to: 'target: relation.second, min: -1' },
  { name: '"after" turned round', file: 'domain/relations.ts', from: 'reference: relation.reference, target: relation.subject', to: 'reference: relation.subject, target: relation.reference' },
  { name: 'earliest reported with the wrong sign', file: 'solve/windows.ts', from: 'min: reverse === Infinity ? null : 0 - reverse', to: 'min: reverse === Infinity ? null : reverse' },
  { name: 'explanation gives the wrong time', file: 'explain/window.ts', from: 'is no earlier than ${formatTime(0 - weight)}', to: 'is no earlier than ${formatTime(weight)}' },
  { name: 'contradictions not detected', file: 'explain/conflict.ts', from: 'if (!first) return null;', to: 'return null;' },
  { name: 'incremental add skips the clash test', file: 'graph/floydWarshall.ts', from: 'if (d[to * n + from]! + weight < 0) return false;', to: '' },
  { name: 'offset never turned into a correction', file: 'domain/relations.ts', from: '...flip(relation) };', to: 'min: relation.min, max: relation.max };' },
  { name: 'offset ends swapped but not negated', file: 'domain/clocks.ts', from: 'min: max === null ? null : 0 - max,', to: 'min: max === null ? null : max,' },
  {
    name: 'reading turned round',
    file: 'domain/relations.ts',
    from: 'reference: nodeFor(relation),\n        target: relation.event,',
    to: 'reference: relation.event,\n        target: nodeFor(relation),',
  },
  {
    name: 'early and late swapped',
    file: 'domain/relations.ts',
    from: 'min: relation.shown - relation.early,\n        max: relation.shown + relation.late,',
    to: 'min: relation.shown - relation.late,\n        max: relation.shown + relation.early,',
  },
  { name: 'displayed minute treated as exact', file: 'domain/relations.ts', from: 'max: relation.shown + relation.late,', to: 'max: relation.shown,' },
  {
    name: 'calibration gives the error instead of the correction',
    file: 'domain/relations.ts',
    from: 'min: relation.min - relation.shown - relation.late,\n        max: relation.max - relation.shown + relation.early,',
    to: 'min: relation.shown - relation.max - relation.late,\n        max: relation.shown - relation.min + relation.early,',
  },
  { name: 'no clock ever set aside', file: 'compile/clockClashes.ts', from: 'if (network.clocks.length === 0) return [];', to: 'return [];' },
  { name: 'only the clashing statements set aside', file: 'compile/clockClashes.ts', from: 'unused: epoch.own, conflicts', to: 'unused: epoch.own.filter((id) => contested.has(id)), conflicts' },
  { name: 'a reading vouches for its own clock', file: 'explain/readings.ts', from: 'if (statementId === reading) continue;', to: '' },
  { name: 'reading range takes the wrong end of the correction', file: 'explain/readings.ts', from: 'min: sum(form.min, bounds.min)', to: 'min: sum(form.min, bounds.max)' },
  { name: 'reading of an inconsistent clock still drawn', file: 'explain/readings.ts', from: 'const setAside = skip.has(id);', to: 'const setAside = false;' },
  { name: 'paths back to the reference not turned round', file: 'explain/readings.ts', from: '(e): Edge => ({ ...e, from: e.to, to: e.from })', to: '(e): Edge => e' },
  { name: 'clock sentence says fast for slow', file: 'domain/clocks.ts', from: 'no more than ${format(-ahead)} slow', to: 'no more than ${formatDuration(-ahead)} fast' },
];

/** The same for clocks that are reset, each found by verify:resets. */
export const RESET_FAULTS: typeof FAULTS = [
  { name: 'every part of a clock shares one correction', file: 'domain/relations.ts', from: 'epochKey(clock, epoch));', to: 'clock);' },
  { name: 'what was seen before a reset put after it', file: 'compile/isolate.ts', from: "if (side === 'before') tie(R, seen, 0, id);", to: "if (side === 'after') tie(R, seen, 0, id);" },
  { name: 'resets taken in the reverse order', file: 'compile/isolate.ts', from: 'from: R, to: index.get(previous)!', to: 'from: index.get(previous)!, to: R' },
  { name: 'time of a check turned round at a reset', file: 'compile/isolate.ts', from: 'tie(R, 0, 0 - r.at, id)', to: 'tie(R, 0, r.at, id)' },
  { name: 'drift rate of a later part lost', file: 'domain/epochs.ts', from: 'drift: (begin ? begin.drift : drift) ?? null,', to: 'drift: drift ?? null,' },
  { name: 'a display allowed to clash its own part', file: 'compile/clockClashes.ts', from: 'if (displayAt(clocks.get(relation.clock)!, relation)) continue;', to: '' },
  { name: 'no part ever set aside for a display', file: 'compile/isolate.ts', from: 'if (displays.length === 0 || possible([...from, ...displays])) return [];', to: 'return [];' },
  { name: 'nothing else put in doubt', file: 'compile/isolate.ts', from: 'return { statements: also, sides };', to: 'return { statements: [], sides: [] as Unit[] };' },
  { name: 'a wrong reset time trusted', file: 'compile/isolate.ts', from: 'if (byId.has(statementId)) misdated.add(statementId);', to: 'if (byId.has(statementId)) continue;' },
  { name: 'an error at a reset taken only from its earliest time', file: 'compile/drift.ts', from: 'max + longestGap(high - max - fact.min, rate));', to: '-Infinity);' },
  { name: 'an error at a reset never compared with one at a stated time', file: 'compile/drift.ts', from: 'if (spare < 0) add(own, own, spare, [fact.statementId, check.statementId', to: 'if (spare < -1e9) add(own, own, spare, [fact.statementId, check.statementId' },
  { name: 'two displays of one moment never clash', file: 'compile/drift.ts', from: 'if (spare < 0) edges.push({ from: node, to: node', to: 'if (spare < -1e9) edges.push({ from: node, to: node' },
  { name: 'an error at a reset checked against one side only', file: 'compile/drift.ts', from: 'Math.min(b.max - a.min, a.max - b.min)', to: 'b.max - a.min' },
  { name: 'a contradicted part still read at its reset', file: 'compile/isolate.ts', from: ' && !bad.has(index.get(clockNode(epoch.key))!)) displays.push(id);', to: ') displays.push(id);' },
  { name: 'a doubted time dissolves the contradiction it showed', file: 'compile/isolate.ts', from: '(bad.has(d.node) && condemned.has(t.statementId))', to: 'false' },
  { name: 'what could alone be the cause kept in use', file: 'compile/isolate.ts', from: "if (alone.length > 0) return ['alone', alone];", to: "if (alone.length > 0) return ['alone', []];" },
  { name: 'only the first possible cause distrusted', file: 'compile/isolate.ts', from: "if (alone.length > 0) return ['alone', alone];", to: "if (alone.length > 0) return ['alone', alone.slice(0, 1)];" },
  { name: 'a cause looked for only among what is said about a clock', file: 'compile/isolate.ts', from: 'return [...from].filter((id) => named.has(id) &&', to: "return [...from].filter((id) => relationClock(byId.get(id)!) !== null && named.has(id) &&" },
  { name: 'the last step keeps what could alone be the cause', file: 'compile/isolate.ts', from: "['alone', causes(kept(), live, conflict)],", to: '' },
];

/** The same for clocks that drift, each checked on drifting cases only. */
export const DRIFT_FAULTS: typeof FAULTS = [
  { name: 'drift ignored', file: 'domain/drift.ts', from: 'shown < 0 ? period + rate.seconds : period - rate.seconds', to: 'period' },
  {
    name: 'rate taken over displayed time',
    file: 'domain/drift.ts',
    from: 'const top = shown * period;\n  const bottom = shown < 0 ? period + rate.seconds : period - rate.seconds;',
    to: 'const top = shown * period + Math.abs(shown) * rate.seconds;\n  const bottom = period;',
  },
  { name: 'gaining and losing the wrong way round', file: 'domain/drift.ts', from: 'const bottom = shown < 0', to: 'const bottom = shown >= 0' },
  { name: 'gap rounded inwards', file: 'domain/drift.ts', from: '(over > 0 ? 1 : 0)', to: '0' },
  { name: 'week taken as five days', file: 'domain/drift.ts', from: 'week: 604_800', to: 'week: 432_000' },
  { name: 'drift the same however long passes', file: 'domain/drift.ts', from: 'Math.abs(minutes) * 60', to: '1440 * 60' },
  { name: 'width of a display ignored', file: 'compile/drift.ts', from: 'a.to + longestGap(b.high - a.low, rate)', to: 'a.to + longestGap(b.high - a.high, rate)' },
  { name: 'range of a check used from the wrong end', file: 'compile/drift.ts', from: '=> a.to + longestGap', to: '=> a.from + longestGap' },
  { name: 'only later events limited', file: 'compile/drift.ts', from: 'if (a !== b) edges.push', to: 'if (a.low.node < b.low.node) edges.push' },
  { name: 'widest of two displays kept', file: 'compile/drift.ts', from: 's.low > known.low.low', to: 's.low < known.low.low' },
  { name: 'an error at one time taken to hold always', file: 'compile/drift.ts', from: 'if (r.at === undefined) clock', to: 'if (r.at !== null) clock' },
  { name: 'standing limits swapped', file: 'compile/drift.ts', from: 'weight: high.high - min', to: 'weight: high.high - max' },
  { name: 'drifting clock not grouped with its events', file: 'compile/drift.ts', from: '...sightings.map((s) => ({', to: '...sightings.slice(1).map((s) => ({' },
  { name: 'checks that cannot both be true accepted', file: 'compile/clockClashes.ts', from: 'if (edge.weight >= 0) continue;', to: 'continue;' },
  { name: 'checks required to agree exactly', file: 'compile/clockClashes.ts', from: 'if (first && second) {', to: 'if (first && second && first.from === second.from) {' },
  { name: 'only the first of two statements named', file: 'explain/window.ts', from: '...(edge.also && { also: edge.also }),', to: '' },
  { name: 'what-if keeps a dropped reading', file: 'explain/window.ts', from: 'driftEdges(drifting, { has: (id) => id !== statementId })', to: 'driftEdges(drifting)' },
  { name: 'only one statement of each pair blamed', file: 'explain/conflict.ts', from: 'first.flatMap(statementsOf)', to: 'first.map((e) => e.statementId)' },
  { name: 'a drifting reading vouches for its own clock', file: 'explain/readings.ts', from: 's.node === event && s !== own', to: 's.node === event' },
  { name: 'a used drifting reading taken for an unused one', file: 'explain/readings.ts', from: '+ real === solvedThere(to)', to: '+ real < solvedThere(to)' },
  { name: 'limits of a left-out reading not put back afterwards', file: 'explain/readings.ts', from: 'whole.set(saved.row, event * n);', to: '' },
  { name: 'error history does not widen', file: 'domain/drift.ts', from: '(rate ? rate.seconds / PERIOD[rate.per] : 0)', to: '(rate ? 0 : 0)' },
  { name: 'error history starts from the wrong end', file: 'explain/history.ts', from: '[time.max, shown.min - time.max]', to: '[time.min, shown.min - time.max]' },
  { name: 'corner of the error history misplaced', file: 'explain/history.ts', from: '/ (2 * slope)', to: '/ (3 * slope)' },
];

/** In what a what-if scenario leaves out, and in which statements are offered for it. */
/** In what is said about why. The paths are from the engine, beside which the wording is copied. */
export const EXPLAIN_FAULTS: typeof FAULTS = [
  { name: 'what an open side rests on looked for the wrong way', file: 'explain/why.ts', from: "side === 'earliest' ? from * n + to : to * n + from", to: "side === 'latest' ? from * n + to : to * n + from" },
  { name: 'a clock error not turned into minutes ahead', file: 'explain/why.ts', from: 'flip(correction.bounds) : null,', to: 'correction.bounds : null,' },
  { name: 'displays at a reset given to the other side', file: 'explain/why.ts', from: "shownBefore: shown('before'),", to: "shownBefore: shown('after')," },
  { name: 'what a reset set aside not listed', file: 'explain/why.ts', from: 'return about ? [{ statementId: id, why }] : [];', to: "return about && why !== 'reset' ? [{ statementId: id, why }] : [];" },
  { name: 'set aside at a reset called a contradiction', file: 'explain/why.ts', from: "else if (withheld.has(id)) reasons.set(id, 'reset');", to: "else if (withheld.has(id)) reasons.set(id, 'conflict');" },
  { name: 'each limit explained by the chain for the other', file: 'explain/why.ts', from: 'boundChain(solution, referenceId, eventId, side);', to: "boundChain(solution, referenceId, eventId, side === 'earliest' ? 'latest' : 'earliest');" },
  { name: 'a limit stated of the wrong end of a step', file: 'explain/window.ts', from: "nodeId: nodes[side === 'latest' ? edge.to : edge.from]!,", to: 'nodeId: nodes[edge.to]!,' },
  { name: 'drift allowed over half the time', file: '../interaction/explanation.ts', from: 'driftAllowed(gap, rate)', to: 'driftAllowed(gap / 2, rate)' },
  { name: 'one display said to link two errors', file: '../interaction/explanation.ts', from: 'shownBefore.length > 0 && shownAfter.length > 0', to: 'shownBefore.length > 0 || shownAfter.length > 0' },
  { name: 'a reset time between two limits called exact', file: '../interaction/explanation.ts', from: 'return min === max ? `That was at', to: 'return min <= max ? `That was at' },
  { name: 'fast and slow exchanged where a side is open', file: '../interaction/explanation.ts', from: "['earliest', 'fast'] : ['latest', 'slow']", to: "['earliest', 'slow'] : ['latest', 'fast']" },
  { name: 'an error at a reset said to hold throughout', file: '../interaction/explanation.ts', from: 'relation.at === undefined\n', to: 'true\n' },
  { name: 'what came back into use judged by the what-if', file: '../interaction/reasons.ts', from: 'restored: is.filter((id) => unused.now.has(id)),', to: 'restored: is.filter((id) => unused.then.has(id)),' },
  { name: 'an order that came back not noticed', file: '../interaction/reasons.ts', from: 'restoredTies: ties(after).filter((t) => !relied.now(t)),', to: 'restoredTies: [],' },
  { name: 'a contradicted reset time still gone by', file: '../interaction/reasons.ts', from: 'return !aside.has(tieName(tie)) && solution.components[solution.componentOf[index.get(event)!]!]!.consistent;', to: 'return !aside.has(tieName(tie)) && index.has(event);' },
  { name: 'a suspect given the words of another reason', file: '../interaction/reasons.ts', from: "time: 'it says when the reset happened, and the clash rests on that',", to: "time: 'it says how far out the clock was'," },
];

export const SCENARIO_FAULTS: typeof FAULTS = [
  { name: 'nothing left out of a scenario', file: 'solve/scenario.ts', from: 'const left = withEnabled(network, statementId, false);', to: 'const left = network;' },
  { name: 'earlier statements left out as well', file: 'solve/scenario.ts', from: 's.id === statementId && s.enabled !== enabled', to: 's.id <= statementId && s.enabled !== enabled' },
  { name: 'the case as it stands solved again', file: 'solve/scenario.ts', from: 'solution: solve(left) };', to: 'solution: solve(network) };' },
  { name: 'one statement of each loop offered', file: 'explain/suspects.ts', from: "for (const id of trouble.conflict.statementIds) mark(id, i, 'loop');", to: "mark(trouble.conflict.statementIds[0]!, i, 'loop');" },
  { name: 'every statement offered for a loop', file: 'explain/suspects.ts', from: "for (const id of trouble.conflict.statementIds) mark(id, i, 'loop');", to: "for (const { id } of network.statements) mark(id, i, 'loop');" },
  { name: 'statements at odds over one clock not offered', file: 'explain/suspects.ts', from: "for (const id of contested) mark(id, i, joint.includes(id) ? 'loop' : 'contested');", to: '' },
  { name: 'contradictions among events overlooked', file: 'explain/suspects.ts', from: '...components.flatMap(', to: '...components.slice(0, 0).flatMap(' },
  { name: 'what was set aside not offered', file: 'explain/suspects.ts', from: 'if (!at && !withheld.has(id)) return [];', to: 'if (!at || withheld.has(id)) return [];' },
  { name: 'contradictions at a reset overlooked', file: 'explain/suspects.ts', from: '...graph.breaks.map(', to: '...graph.breaks.slice(0, 0).map(' },
  { name: 'contradictions within a clock overlooked', file: 'explain/suspects.ts', from: '...clashes.map(', to: '...clashes.slice(0, 0).map(' },
];

/** Marks beside a suspect, checked word for word by the explanation checker. */
export const MARK_FAULTS: typeof FAULTS = [
  { name: 'an error at a reset never tried against one other statement', file: 'compile/clockClashes.ts', from: 'if (drifts) for (const id of atResetDisagreements(nodes, new Set(epoch.own), drifts)) apart.add(id);', to: '' },
  { name: 'a joint clash said to be between two statements', file: 'explain/suspects.ts', from: "joint.includes(id) ? 'loop' : 'contested'", to: "'contested'" },
];
