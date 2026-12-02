// Protocol-controlled agents. No Firebase or credentials in this module.
import { moderatorRequest, MODERATOR_PROMPT_VERSION } from './moderator-prompts.mjs';
import { composePeer } from './peer-dialogue.mjs';
import { AgentError } from './errors.mjs';
import { controlledModerator } from './controlled-moderator.mjs';
import protocol from '../content/factual-protocol.json' with { type: 'json' };
export { AgentError } from './errors.mjs';
export { peerRequest, peerReviewRequest } from './peer-dialogue.mjs';

export const PROMPT_VERSION = 'protocol-agents-v6.2';
export const DEFAULT_MODEL = 'gpt-4.1-mini-2025-04-14';
export const DEFAULT_PEER_MODEL = 'gpt-4.1-2025-04-14';
export const TEMPERATURE = 0.2;
const CONDITIONS = ['neutral', 'pro_participant', 'pro_debater'];

export function contextFor(p, trial, messages) {
  const t = p.trials?.[`t${trial}`];
  if (p.status !== 'rounds' || p.round !== trial || t?.step !== 'discuss')
    throw new AgentError(409, 'inactive_round', 'This discussion is no longer active.');
  if (p.agentMode !== 'live') throw new AgentError(409, 'wrong_mode', 'This session uses the scripted study. Start a new test for live agents.');
  const condition = Array.isArray(p.conditionOrder) ? p.conditionOrder[trial] : p.condition;
  if (!CONDITIONS.includes(condition)) throw new AgentError(409, 'unassigned', 'The mediator has not been assigned.');
  const initial = p.initial?.find((i) => i.claimId === t.claimId);
  const side = initial?.answer === 'dontknow' ? initial.lean : initial?.answer;
  if (!['true', 'false'].includes(side)) throw new AgentError(409, 'no_stance', 'A starting position is required.');
  const msgs = [...messages].sort((a, b) => a.seq - b.seq);
  if (msgs.some((m, i) => m.trial !== trial || m.seq !== i || !['participant', 'debater', 'moderator'].includes(m.sender)
    || typeof m.text !== 'string' || m.text.length > 3000))
    throw new AgentError(409, 'invalid_history', 'The discussion history is incomplete. Please reload.');
  return { condition, claimId: t.claimId, participantSide: side, peerSide: side === 'true' ? 'false' : 'true', messages: msgs,
    factual: [protocol.version, protocol.previousVersion].includes(p.protocolVersion) };
}

export function discussionWindow(p, trial, now = Date.now()) {
  const mode = p.isTest && p.timingMode === 'fast' ? 'fast' : 'real';
  const timing = p.protocolVersion === protocol.version ? protocol[mode]
    : p.protocolVersion === protocol.previousVersion ? protocol.previous[mode] : null;
  if (!timing) return null;
  const openedAt = p.trials?.[`t${trial}`]?.discussionOpenedAt;
  if (!Number.isFinite(openedAt) || now >= openedAt + timing.durationMs)
    throw new AgentError(409, 'inactive_round', 'This discussion is no longer active.');
  return {
    moderatorDueAt: openedAt + timing.moderatorAtMs,
    followUpAt: timing.followUpAtMs === undefined ? undefined : openedAt + timing.followUpAtMs,
  };
}

export function pendingBot(messages) {
  const last = messages.at(-1);
  if (!last) return null;
  if (last.sender === 'participant') return messages.some((m) => m.sender === 'debater') ? 'debaterFollowUp' : 'debaterOpening';
  if (last.sender === 'debater' && !messages.some((m) => m.sender === 'moderator')) return 'moderator';
  return null;
}

export async function callModel(request, { apiKey, model = DEFAULT_MODEL, fetchImpl = fetch, timeoutMs = 35_000, temperature = TEMPERATURE }) {
  if (!apiKey?.trim()) throw new AgentError(503, 'not_configured', 'Live discussion is not configured. Please contact the researcher.');
  const start = Date.now();
  let response;
  try {
    response = await fetchImpl('https://api.openai.com/v1/responses', {
      method: 'POST', signal: AbortSignal.timeout(Math.max(1, Math.min(35_000, timeoutMs))),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, temperature, max_output_tokens: 1000, store: false,
        instructions: request.instructions, input: request.input,
        text: { format: { type: 'json_schema', name: 'study_reply', strict: true, schema: request.schema } } }),
    });
  } catch {
    throw new AgentError(504, 'model_timeout', 'The response could not be generated. Please try again.');
  }
  if (!response.ok) {
    // Never forward upstream error bodies: they can contain credentials or participant text.
    throw new AgentError(503, response.status === 429 ? 'model_busy' : 'model_unavailable', 'The discussion service is unavailable. Please try again or contact the researcher.');
  }
  const body = await response.json().catch(() => null);
  if (!body || body.status !== 'completed' || body.output?.some((o) => o.content?.some((c) => c.type === 'refusal')))
    throw new AgentError(502, 'incomplete_response', 'The response could not be completed. Please try again.');
  let data;
  try {
    data = JSON.parse(body.output.flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text).join(''));
  } catch { throw new AgentError(502, 'invalid_response', 'The response could not be read. Please try again.'); }
  return { data, metadata: {
    model: body.model ?? model, responseId: body.id ?? '', latencyMs: Date.now() - start,
    inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0,
  } };
}

export async function generateBot({ claim, context, bot, condition, modelOptions }) {
  const generation = { mode: 'live', promptVersion: PROMPT_VERSION, temperature: TEMPERATURE };
  if (bot === 'moderator') {
    if (context.factual) return controlledModerator({ claim, context, condition, callModel, modelOptions });
    const request = moderatorRequest(claim, condition, context.messages);
    const { data, metadata } = await callModel(request, modelOptions);
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!text || text.length > 3000 || !/\?[”’"')]*$/.test(text))
      throw new AgentError(502, 'invalid_moderator_reply', 'The moderator response could not be completed. Please try again.');
    return { sender: 'moderator', text,
      generation: { ...generation, ...metadata, promptVersion: MODERATOR_PROMPT_VERSION,
        strategy: 'song-2026-published-prompt', moderatorRole: request.role } };
  }
  const promptVersion = !context.factual ? PROMPT_VERSION : bot === 'debaterOpening'
    ? 'protocol-agents-v8-reviewed-brief' : 'protocol-agents-v9-reviewed-follow-up';
  const peer = await composePeer({ claim, context, bot,
    modelOptions: { ...modelOptions, model: modelOptions?.peerModel || modelOptions?.model || DEFAULT_PEER_MODEL },
    callModel, promptVersion, temperature: TEMPERATURE });
  return context.factual && bot === 'debaterOpening' ? { ...peer, openingSide: context.peerSide } : peer;
}
