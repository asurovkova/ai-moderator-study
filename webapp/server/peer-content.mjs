// Reviewed topic-specific reasoning for the reported lightning conversation.
// The TRUE side records misconception rationales, not verified scientific facts.
// Verified FALSE-side basis: https://www.weather.gov/safety/lightning-myths
export const PEER_CONTENT_VERSION = 'peer-content-v2';
const lightning = {
  text: 'Lightning never strikes the same place twice',
  true: {
    opening: 'I interpret the saying as referring to the exact same point. With so many possible points to hit, an identical repeat seems extraordinarily unlikely to me.',
    followUps: [
      'I distinguish the exact same contact point from different points on the same building. A repeat somewhere on a large structure would not settle that distinction for me.',
      'My reasoning is about the size of the target: a repeat within a broad area seems different from a repeat at one identical point.',
      'I would want to know whether an example identifies the same contact point, rather than merely the same general location.',
      'I am relying on the everyday meaning of the saying and the apparent improbability of an exact repeat. That is the reason I am leaning toward true.',
    ],
    source: null,
    clarifications: {
      opening: [
        'I mean one identical contact point, rather than different points somewhere in the same area. I find an exact repeat hard to believe because the target would be so narrow.',
        'The distinction I am making is between the same general location and the same exact point. I would want an example that makes that distinction clear.',
      ],
    },
  },
  false: {
    opening: 'A low probability is not the same as impossibility. The claim says lightning never returns to a place, and a single repeat would be enough to disprove it.',
    followUps: [
      'The key distinction is between unlikely and impossible. Even if a repeat were rare, that would not justify saying it can never happen.',
      'A place does not stop being tall or exposed after a strike. The features that made it a likely target can remain afterward.',
      'The National Weather Service states that lightning can repeatedly hit the same place, especially a tall, isolated object.',
      'A discharge does not mean a location is permanently protected from later lightning. That conclusion does not follow from one strike.',
    ],
    source: { title: 'US National Weather Service, Lightning Myths and Facts', url: 'https://www.weather.gov/safety/lightning-myths' },
    clarifications: {
      opening: [
        'You are describing a small chance of a repeat. I am distinguishing a small chance from no chance at all: even one repeat would make the word "never" incorrect.',
        'My objection is to "never", not to your point that an event might be unlikely. Unlikely events can still happen, so low probability alone does not establish that repeats are impossible.',
      ],
      argument_0: [
        'A small probability still allows an event to happen. Saying it can never happen requires a stronger claim than saying it is rare.',
        'The issue is whether a repeat is possible, not whether it is common. One actual repeat would be enough to defeat an absolute claim about "never".',
      ],
    },
  },
};

export function peerScript(claim, side) {
  return claim.id === 'F03' && claim.text === lightning.text ? lightning[side] : { ...claim.sides[side], source: null };
}
