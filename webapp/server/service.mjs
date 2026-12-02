import { AgentError, contextFor, discussionWindow, generateBot, pendingBot } from './agents.mjs';
import { reviewedClaim } from './reviewed-claims.mjs';

export function createAgentService({ modelOptions, allowStudy = false, maxConcurrent = 8 }) {
  const inFlight = new Map();
  return async function nextReply({ uid, trial, seq, store }) {
    if (!Number.isInteger(trial) || trial < 0 || trial > 2 || !Number.isInteger(seq) || seq < 1 || seq > 120)
      throw new AgentError(400, 'invalid_turn', 'Invalid discussion turn.');
    const p = await store.participant();
    if (!p) throw new AgentError(403, 'not_joined', 'Please enter the study first.');
    if (!p.isTest && (!allowStudy || !(await store.config())?.studyOpen))
      throw new AgentError(403, 'study_disabled', 'Live recruitment is not enabled. Please contact the researcher.');
    // Validate state even when returning an already saved result (e.g. after a retry).
    contextFor(p, trial, []);
    const window = discussionWindow(p, trial);
    const cached = await store.message(trial, seq);
    if (cached) {
      if (cached.sender === 'participant' || cached.generation?.mode !== 'live')
        throw new AgentError(409, 'occupied_turn', 'This turn has already been used. Please reload.');
      return cached;
    }
    const key = `${uid}:${trial}:${seq}`;
    if (inFlight.has(key)) return inFlight.get(key);
    if ([...inFlight.keys()].some((k) => k.startsWith(`${uid}:`)))
      throw new AgentError(409, 'turn_pending', 'A reply is already being prepared.');
    if (inFlight.size >= maxConcurrent) throw new AgentError(503, 'busy', 'The discussion service is busy. Please try again.');
    const work = (async () => {
      const messages = await store.messages(trial);
      const context = contextFor(p, trial, messages);
      const bot = pendingBot(context.messages);
      if (!bot || context.messages.length !== seq)
        throw new AgentError(409, 'stale_turn', 'The discussion has moved on. Please reload.');
      if (bot === 'moderator' && window && Date.now() < window.moderatorDueAt)
        throw new AgentError(409, 'moderator_not_due', 'The moderator will respond when the opening period ends.');
      if (bot === 'debaterFollowUp' && window?.followUpAt !== undefined && Date.now() < window.followUpAt)
        throw new AgentError(409, 'follow_up_not_due', 'The follow-up discussion has not started yet.');
      const claim = await store.claim(context.claimId);
      if (!claim?.sides?.true || !claim?.sides?.false) throw new AgentError(503, 'missing_claim', 'The discussion claim is unavailable.');
      if (context.factual && !reviewedClaim(claim))
        throw new AgentError(503, 'unreviewed_claim', 'This discussion claim is unavailable. Please contact the researcher.');
      const generated = await generateBot({ claim, context, bot, condition: context.condition, modelOptions });
      // Do not save a delayed response after withdrawal, ending, or moving to another round.
      const fresh = await store.participant();
      if (!fresh) throw new AgentError(409, 'inactive_round', 'This discussion has ended.');
      const latest = contextFor(fresh, trial, []);
      discussionWindow(fresh, trial);
      if (latest.claimId !== context.claimId || latest.participantSide !== context.participantSide || latest.condition !== context.condition)
        throw new AgentError(409, 'changed_round', 'The discussion has changed. Please reload.');
      return store.save({ trial, seq, clientAt: Date.now(), ...generated });
    })();
    inFlight.set(key, work);
    try { return await work; } finally { inFlight.delete(key); }
  };
}
