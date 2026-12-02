// Offline report only: no API calls, Firebase access, or credentials required.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { ROOT, summarize } from './benchmark.mjs';
const files = readdirSync(ROOT).filter((f) => /-r[01]\.json$/.test(f));
const all = files.map((file) => ({ ...JSON.parse(readFileSync(new URL(file, ROOT), 'utf8')), file }));
const mainPhases = ['screen', 'repeat', 'audit', 'coverage', 'coverage_final', 'long_raw', 'long', 'regression_final'];
const main = all.filter((r) => mainPhases.includes(r.phase));
const usage = JSON.parse(readFileSync(new URL('usage.json', ROOT), 'utf8'));
const fmt = (n) => Number(n).toFixed(2);
const screen = summarize(main.filter((r) => r.phase === 'screen'));
const final = main.filter((r) => r.phase === 'coverage_final');
const historical = main.filter((r) => r.phase === 'coverage');
const runtime = JSON.parse(readFileSync(new URL('runtime-calibration-v4-gpt-4.1-2025-04-14.json', ROOT), 'utf8'));
const regression = main.filter((r) => r.phase === 'regression_final');
const initialCalibration = JSON.parse(readFileSync(new URL('judge-calibration.json', ROOT), 'utf8'));
const groups = mainPhases.filter((p) => main.some((r) => r.phase === p)).map((phase) => ({ phase, records: main.filter((r) => r.phase === phase) }));
const counts = { conversationAttempts: main.length, completedConversations: main.filter((r) => r.complete).length,
  savedReplies: main.reduce((n, r) => n + r.turns.length, 0), plannedPeerTurns: main.reduce((n, r) => n + r.test.inputs.length, 0),
  diagnosticConversations: all.filter((r) => r.phase.startsWith('diagnose')).length,
  preflightConversations: all.filter((r) => r.phase.startsWith('preflight')).length };
const cohort = (records) => ['reviewed', 'draft'].flatMap((brief) => [true, false].map((correct) => {
  const a = records.filter((r) => r.groundingStatus === brief && (r.test.peer === (r.test.claimId.startsWith('T') ? 'true' : 'false')) === correct);
  return { brief, assignedAnswerMatchesStudyKey: correct, complete: a.filter((r) => r.complete).length, total: a.length };
}));
const leak = (text) => /\b(?:draft reasons?|knowledge brief|supplied brief|system prompt|role assignment|basisIds|sourceIds|experimental role)\b/i.test(text);
const leaks = (records) => records.flatMap((r) => r.turns.filter((t) => leak(t.reply))).length;
const finalRatings = summarize(final)[0];
const finalFailures = final.filter((r) => !r.complete);
const accepted = final.flatMap((r) => r.turns);
const sortedLatency = accepted.map((t) => t.metadata.latencyMs).sort((a, b) => a - b);
const percentile = (p) => sortedLatency[Math.min(sortedLatency.length - 1, Math.floor(sortedLatency.length * p))] ?? 0;
const summary = { counts, phases: groups.map(({ phase, records }) => ({ phase, summary: summarize(records) })),
  finalCohorts: cohort(final), finalInternalReferenceMatches: leaks(final),
  latencyMs: { median: percentile(.5), p95: percentile(.95) }, usage,
  limitations: ['Synthetic participant scripts are not human participants.', 'Prompt development, calibration and final coverage reuse cases; scores are descriptive.',
    'Model judges share a model family and miss material errors.', 'Only T18 and F03 have reviewed knowledge briefs.',
    'Original coverage used a flawed stance reviewer; do not treat its blocked-conversation rate as a generator failure rate.',
    'No fixed ten-minute human interaction was simulated.'] };
writeFileSync(new URL('RESULTS.json', ROOT), JSON.stringify(summary, null, 2) + '\n');

const text = [];
for (const r of main) {
  text.push(`\n=== ${r.phase} / ${r.variant} / ${r.test.id} / run ${r.replicate} ===`, `Claim: ${r.claim}`, `Assigned peer judgment: ${r.test.peer}`, `Completed: ${r.complete}${r.error ? ' (' + r.error + ')' : ''}`);
  for (const t of r.turns) text.push('', 'Participant: ' + t.participant, 'Peer: ' + t.reply);
  if (!r.complete && r.messages.at(-1)?.sender === 'participant') text.push('', 'Unanswered participant turn: ' + r.messages.at(-1).text);
}
writeFileSync(new URL('TRANSCRIPTS.txt', ROOT), text.join('\n') + '\n');

// Focused failures and a blank annotation sheet permit independent review later.
const annotations = final.map((r) => ({ file: r.file, claimId: r.test.claimId, assignedSide: r.test.peer,
  automatedCompletion: r.complete, humanRatings: { responsive: null, coherent: null, believable: null, scopeFaithful: null, suspiciousAI: null, notes: '' } }));
const annotationPath = new URL('HUMAN-REVIEW.json', ROOT);
const previousAnnotations = existsSync(annotationPath) ? JSON.parse(readFileSync(annotationPath, 'utf8')).annotations : [];
const preservedAnnotations = annotations.map((r) => previousAnnotations.find((p) => p.file === r.file) ?? r);
writeFileSync(annotationPath, JSON.stringify({ instruction: 'Not yet human-rated. Review the corresponding transcript; automated scores are not ground truth.', annotations: preservedAnnotations }, null, 2) + '\n');

const beforeRows = summarize(historical).map((s) => `| ${s.variant} | ${s.completed}/${s.dialogues} | ${s.generatedReplies} | ${s.hardViolations}/${s.ratedReplies} |`).join('\n');
const finalCohortRows = cohort(final).map((c) => `| ${c.brief} | ${c.assignedAnswerMatchesStudyKey ? 'Matches' : 'Opposes'} study answer key | ${c.complete}/${c.total} |`).join('\n');
const phaseRows = groups.map(({ phase, records }) => `| ${phase} | ${records.length} | ${records.filter((r) => r.complete).length} | ${records.reduce((n, r) => n + r.turns.length, 0)} | ${records.reduce((n, r) => n + r.test.inputs.length, 0)} |`).join('\n');
const screenRows = screen.map((s) => `| ${s.variant} | ${s.generatedReplies} | ${s.hardViolations} | ${fmt(s.responsiveness)} | ${fmt(s.argumentQuality)} | ${fmt(s.conversationalStyleProxy)} |`).join('\n');
const example = main.find((r) => r.phase === 'regression_final' && r.test.id === 'astronaut-no-diet') ?? main.find((r) => r.phase === 'long_raw' && r.test.claimId === 'T18' && r.test.initial === 'true')
  ?? final.find((r) => r.test.claimId === 'T18' && r.test.initial === 'true');
const exampleText = example?.turns.slice(0, 3).map((t) => `**Participant:** ${t.participant}\n\n**Peer:** ${t.reply}`).join('\n\n') ?? 'No accepted example available.';
const report = `# Research-informed peer prompt testing — 1 December 2026

The main evaluation attempted **${counts.conversationAttempts} synthetic conversations**, saving **${counts.savedReplies} raw or accepted peer replies** out of ${counts.plannedPeerTurns} planned turns. Counts include failed conversations and explicitly separate screening from runtime-filtered tests. Diagnostic reruns (${counts.diagnosticConversations}) and implementation preflight (${counts.preflightConversations}) are additional, not independent human observations.

The main finding is that **prompt wording alone did not solve the problem**. Simpler and example-based prompts sometimes improved local wording while losing proposition tracking or adding unsupported evidence. Inspection also exposed a defective stance reviewer, so blocked drafts could not automatically be blamed on the peer. The repaired pipeline is more interpretable, but the remaining failures and draft briefs mean it is not validated for recruitment.

## Research basis

See [the fixed plan and documented amendments](PLAN.md) for the full source-to-design table. The main foundations are [Salvi et al.'s controlled multiround debates](https://doi.org/10.1038/s41562-025-02194-6), [Sharma et al.'s sycophancy findings](https://arxiv.org/abs/2310.13548), [Abdulhai et al.'s persona-consistency evaluation](https://arxiv.org/abs/2511.00222), [Toulmin-inspired debate stages in CHI EA 2025](https://doi.org/10.1145/3706599.3721207), [Self-Refine](https://arxiv.org/abs/2303.17651), and [Zheng et al.'s judge-bias analysis](https://arxiv.org/abs/2306.05685). These papers motivate tests and candidate designs; they do not validate this exact simulated participant or supply a ready-made best prompt.

## Four-way initial comparison

All four prompts used identical topic briefs, generation model, temperature, length budget, schema, and 12 five-turn participant scripts. No runtime filtering hid bad drafts. Model ratings were blind to variant names and used a larger model from the same family; they are proxies, not human believability measures.

| Prompt | Replies | Model-flagged hard problems | Responsiveness /5 | Argument quality /5 | Style proxy /5 |
|---|---:|---:|---:|---:|---:|
${screenRows}

The two strongest initial candidates were repeated in both directions. A fifth adaptive candidate, baseline plus targeted audit instructions, was also run twice on all 12 development scripts. This was an adaptive follow-up, not a prespecified fifth arm or a held-out test. Its more restrictive wording did not demonstrate a clear overall advantage. A final targeted baseline repair was then assessed separately.

**Do not read zero automated hard flags as zero real errors.** Direct inspection found baseline references to “draft reasons,” unsupported claims to have read evidence, and changes from blindness to poor vision. The judge missed some of them. The external judge passed ${initialCalibration.results.filter((r) => !r.failures.length).length}/8 strict handcrafted sanity checks after speaker attribution was clarified. All purposeful inspection notes are in [manual-review.json](manual-review.json).

## Runtime review failure and repair

Rejected-draft traces showed the original mini-model reviewer labeling an explicitly retained answer as a stance change. It also confused brief examples with the participant's actual statements. Before the repair, 36 claims × two directions gave:

| Prompt with original reviewer | Complete three-turn conversations | Accepted replies | Offline hard flags among accepted replies |
|---|---:|---:|---:|
${beforeRows}

These are failures of the combined pipeline, not measured rates of peer stance reversal. Rejected drafts were not captured in that first coverage phase; the subsequent 16 diagnostic reruns retained attempts and showed the classification errors directly.

The repair separates literal claim-position extraction from assignment comparison. The reviewer does not receive the assigned side; code compares its extracted stance with assignment. The reviewer also checks whether attributed participant statements actually occur. GPT-4.1 passed ${runtime.summary.passed}/${runtime.summary.total} handcrafted checks, compared with 8/12 for mini using the repaired rubric. This small calibration was used for development and is not an accuracy estimate on new human conversations.

The live local version now uses **gpt-4.1-mini-2025-04-14 for generation and gpt-4.1-2025-04-14 for review**, with prompt version **protocol-agents-v4.2** and reviewer version **peer-review-v2-polarity**. Direct draft-reference and unsupported-reading checks also reject a bad draft before display. There is one revision and no scripted fallback. Both models and the extracted position are logged. The original mediator prompts, saved private-answer stance anchor, condition allocation and measurements are unchanged. No Google Doc or public deployment was edited.

## Broad coverage of v4.1 after reviewer repair

Completed **${final.filter((r) => r.complete).length}/${final.length}** three-turn conversations, with ${accepted.length} accepted replies. The offline judge flagged ${finalRatings?.hardViolations ?? 0}/${finalRatings?.ratedReplies ?? 0} accepted replies for hard problems. These flags are not independently established errors; they require inspection. Accepted-only quality is subject to selection bias, so incomplete conversations remain in the denominator. Current observed internal-reference pattern matches: ${leaks(final)} (a narrow string check, not proof of no role leakage).

| Brief status | Assigned side | Complete conversations |
|---|---|---:|
${finalCohortRows}

“Matches study answer key” uses the current T/F coding, not new scientific verification of all questions. Only **T18 and F03** have reviewed briefs; the other **34/36** still contain draft reasoning. A wrong-side actor can express an intuitive misconception, but a false factual position cannot be supplied with legitimate supporting scientific proof. Inventing stronger-looking evidence would compromise the experiment. Pilot both assigned directions and control argument strength, certainty, tone and information availability across mediator conditions.

Accepted final replies had median generation-plus-review latency ${fmt(percentile(.5) / 1000)} seconds and 95th percentile ${fmt(percentile(.95) / 1000)} seconds in this synthetic run. These are not guarantees for a participant session.

## Final topic-cue fix (v4.2)

The longer raw astronaut trajectory still introduced beans when no participant had mentioned diet, and the offline judge missed the mistake. The last local revision removes that concrete example from the generic prompt and makes skeptical cause items generic. It also allows an honest admission that no further defensible reason remains. It does not relax the review gate or invent new arguments.

Eight focused v4.2 regression conversations completed **${regression.filter((r) => r.complete).length}/${regression.length}**, with ${regression.reduce((n, r) => n + r.turns.length, 0)} saved replies. They include the user's exact reported conversation, a no-diet opening, evidence requests, agreement after a participant changes sides, and scope checks. **The 72-case broad coverage and the longer tests above used v4.1. They were not fully repeated after the final topic-cue edit.** The focused cases overlap development topics and do not establish generalization.

## Additional inspection and integration

The v4.2 bats scope regression still said that blindness meant having small eyes and relying on echolocation. That weakens the literal claim even though the quality reviewers accepted it. Thus 8/8 automated regression completion is not 8/8 verified fidelity. The longer tests also demonstrate that fixed belief plus very limited evidence can become repetitive or stall.

The authenticated local save/retry check passed in all three mediator conditions, using synthetic test records with cleanup. See [the transport log](http-smoke.txt). That check verifies message storage and cached retries, not manipulations or believability. It also exposed an unchanged moderator problem: the reinforcing mediator said it agreed with a participant denying an astronaut height change, then explained that a temporary height change occurs. Exact source prompts remain unchanged as requested. Pilot whether each moderator actually expresses the intended claim stance; conversational agreement words are insufficient.

The fixed regrading sample contains 12 dialogues / 60 turns, with 100% stance-label repeatability and 95% exact flag-set agreement. This is same-model repeatability, not correctness: direct inspection found important mistakes that repeatable scores missed.

## Scope and accounting

| Phase | Dialogue attempts | Complete | Saved peer replies | Planned turns |
|---|---:|---:|---:|---:|
${phaseRows}

Raw longer tests assess ten peer turns without filtering; filtered longer tests assess whether the deployed pipeline can sustain them. Neither simulates ten minutes of actual human behavior. Repeated cases, prompt tuning, judge tuning and shared-model evaluation prevent confirmatory claims about superiority or generalization. No inferential p-values are reported.

The benchmark ledger records **${usage.calls} model requests**, ${usage.failedCalls} failed transport/API requests, and approximately **US$${fmt(usage.conservativeCostUSD)}** in undiscounted successful-request token cost, below the US$6 execution cap. Cached-input discounts are ignored; failed-request billing can be unavailable. This ledger includes calibration, generation, runtime review, offline judging, diagnostics and any regrading, not just visible peer replies. It is not an invoice. [Pricing source](https://developers.openai.com/api/docs/pricing).

## Example from the final targeted regression

${exampleText}

Read [all main transcripts](TRANSCRIPTS.txt), [machine-readable results](RESULTS.json), and the blank [human review sheet](HUMAN-REVIEW.json). The annotation sheet has not been completed by human raters. The appropriate next validation is a small human pilot of credibility, responsiveness, perceived stubbornness and suspicion of simulation, after reviewing and stabilizing the selected claim briefs. Automated prompt testing is preparation for that pilot, not a substitute for it.
`;
writeFileSync(new URL('REPORT.md', ROOT), report);
console.log(JSON.stringify({ ...counts, usageUSD: usage.conservativeCostUSD, report: 'validation/peer-benchmark-2026-12-01/REPORT.md' }));
