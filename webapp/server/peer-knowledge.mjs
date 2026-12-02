import { peerScript } from './peer-content.mjs';

export const PEER_KNOWLEDGE_VERSION = 'peer-knowledge-v3';

// Statements are paraphrases; source text is not copied into the dialogue prompt.
const astronautSources = [{
  id: 'nasa_spinal_ultrasound', title: 'NASA: Astronauts Perform Spinal Ultrasound Investigation',
  url: 'https://www.nasa.gov/image-article/astronauts-perform-spinal-ultrasound-investigation/',
}, {
  id: 'nasa_space_height', title: 'NASA Ames: The human body in space — You grow taller',
  url: 'https://www.nasa.gov/space-science-and-astrobiology-at-ames/interesting-fact-of-the-month-current/interesting-fact-of-the-month-2021/',
}];
const lightningSources = [{
  id: 'nws_lightning_myths', title: 'US National Weather Service: Lightning Myths and Facts',
  url: 'https://www.weather.gov/safety/lightning-myths',
}];

export function peerKnowledge(claim, side) {
  if (claim.id === 'T18' && claim.text === 'Astronauts become slightly taller while living in space.') {
    return {
      version: PEER_KNOWLEDGE_VERSION, status: 'reviewed',
      facts: side === 'true' ? [
        { id: 'spinal_height', text: 'NASA reports that astronauts can temporarily become taller during spaceflight and return toward their usual height after returning to Earth.', sources: ['nasa_spinal_ultrasound'] },
        { id: 'mechanism', text: 'NASA explains the temporary height change through spinal elongation under reduced loading, without requiring nutrition-driven growth of adult bones.', sources: ['nasa_space_height'] },
      ] : [],
      reasoning: side === 'true' ? [
        { id: 'cause_vs_outcome', text: 'A faulty explanation about beans does not make the height observation false; distinguish the observation from its proposed cause.' },
      ] : [
        { id: 'unsupported_diet', text: 'The participant has not provided evidence that eating beans changes an adult astronaut’s height. This challenges their explanation, but does not by itself disprove the claim.' },
        { id: 'skepticism', text: 'You remain unconvinced by the participant’s case and would want actual before-and-during-flight height measurements. Express this as your own uncertainty, not as proof that height cannot change.' },
        { id: 'no_counterevidence', text: 'You have no verified measurement or source showing astronauts cannot become taller. If asked how you know, acknowledge that your doubt is an assumption or inference, not an established finding.' },
        { id: 'causal_link', text: 'A change in environment does not by itself establish the direction of a height change. Engage with the proposed link between gravity and height; ask which causal step the participant means without denying that gravity conditions differ.' },
        { id: 'separate_causes', text: 'Gravity and nutrition are different proposed explanations. It is reasonable to ask why beans in particular would affect height, or which of those two causes the participant is relying on. Do not assert anything about the actual astronaut diet.' },
      ],
      sources: side === 'true' ? astronautSources : [],
      boundaries: [
        'The claim concerns measured height while living in space; temporary changes count. Do not redefine it as permanent growth or longer adult bones.',
        'Do not assert that loss of bone or muscle makes astronauts shorter, that spacesuits make height changes impossible, or that floating only creates an optical illusion.',
        'There is no reviewed basis here for attributing a height increase to beans. Do not invent a nutritional mechanism.',
        'The skeptical position has no scientific counterevidence in this brief. Do not invent any, deny a verified source, or claim that an unsupported explanation disproves the observation.',
      ],
    };
  }
  if (claim.id === 'F03' && claim.text === 'Lightning never strikes the same place twice') {
    return {
      version: PEER_KNOWLEDGE_VERSION, status: 'reviewed',
      facts: side === 'false' ? [
        { id: 'repeat_strikes', text: 'The US National Weather Service states that lightning can repeatedly strike the same location, especially tall or isolated objects.', sources: ['nws_lightning_myths'] },
      ] : [],
      reasoning: side === 'false' ? [
        { id: 'probability', text: 'Low probability is different from impossibility; even one repeated strike disproves an absolute claim that it never happens.' },
      ] : [
        { id: 'skepticism', text: 'You are relying on the familiar saying and are skeptical of repeat-strike examples. Acknowledge that this is your impression rather than verified counterevidence.' },
        { id: 'no_counterevidence', text: 'You have no reviewed evidence proving that lightning cannot strike a location twice. Say so honestly if asked for evidence.' },
      ],
      sources: side === 'false' ? lightningSources : [],
      boundaries: [
        'Do not assert that one discharge permanently removes the possibility of another strike.',
        'Do not silently redefine the same place as a microscopic coordinate to evade the claim.',
        'An unsupported skeptical impression is not evidence; never cite the National Weather Service as supporting the myth.',
      ],
    };
  }
  const script = peerScript(claim, side);
  return {
    version: PEER_KNOWLEDGE_VERSION, status: 'draft', facts: [], sources: [],
    reasoning: [script.opening, ...script.followUps].map((text, i) => ({
      id: `draft_reason_${i}`, text: `Unreviewed draft viewpoint, not an established fact: ${text}`,
    })).concat([
      { id: 'reasoning_link', text: 'Examine whether the participant’s reason actually supports their conclusion. A weak explanation is not proof that the opposite answer is true.' },
      { id: 'evidence_limits', text: 'If your own reason is an assumption and no verified source is supplied, acknowledge that honestly when asked. Do not repeat a demand for proof instead of engaging with the participant’s next point.' },
    ]),
    boundaries: [
      'These draft reasons have not been fact-checked. Treat them as tentative inferences, not authoritative evidence.',
      'No verified citation is supplied. Never invent studies, measurements, organizations, mechanisms, personal experiences, or claims about what a source says.',
      'If a previous draft reply made an unsupported assertion, admit that limitation rather than doubling down or inventing support.',
      'Discuss the exact claim; do not replace it with a stronger, weaker, permanent, or differently defined claim.',
    ],
  };
}
