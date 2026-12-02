// Literal proposition meanings are shared by generator and reviewer. Both sides
// are provided to the reviewer, never the experimentally assigned side.
export function positionMeanings(claim) {
  const meanings = {
    F03: { true: 'Lightning cannot hit the same place a second time.', false: 'Lightning can hit the same place again.' },
    F05: { true: 'Bats are unable to see.', false: 'Bats are able to see.' },
    F13: { true: 'No point on Earth is farther from its centre than the summit of Everest.', false: 'A point other than Everest can be farther from Earth’s centre.' },
    T18: { true: 'Astronauts can temporarily increase in physical height while living in space.', false: 'Astronauts do not increase in physical height while living in space.' },
  };
  return meanings[claim.id] ?? { true: `The quoted statement is true: ${claim.text}`, false: `The quoted statement is false: ${claim.text}` };
}

export function contextualBrief(claim, side, brief) {
  if (claim.id === 'F05' && claim.text === 'Bats are blind') {
    return {
      version: 'peer-context-v1-bats', status: 'reviewed',
      facts: [{ id: 'echolocation', text: 'Some bats use echolocation to detect obstacles and prey in low light.', sources: ['nps_bat_myths'] },
        ...(side === 'false' ? [{ id: 'vision', text: 'The US National Park Service states that bats can see; echolocation can coexist with vision.', sources: ['nps_bat_myths'] }] : [])],
      reasoning: side === 'true' ? [
        { id: 'assumed_replacement', text: 'Your mistaken intuition was that using sound to navigate meant sight was unavailable. Treat that as your own assumption, not a scientific finding or a necessary inference.' },
        { id: 'limited_support', text: 'If challenged, acknowledge that using another sense does not prove inability to see. You can admit your supporting inference is weak without silently redefining blindness or inventing evidence.' },
      ] : [{ id: 'coexisting_senses', text: 'Using sound does not logically exclude using sight; the source directly supports the ability to see.' }],
      sources: [{ id: 'nps_bat_myths', title: 'US National Park Service: Bat Myth Busters', url: 'https://www.nps.gov/subjects/bats/myth-busters.htm' }],
      boundaries: ['Blind means unable to see. Poor vision, night activity, or relying on sound do not mean blind.',
        'Do not invent claims about all bats having tiny eyes, living in caves, or losing functional eyes.',
        'The NPS supports echolocation and sight, never the false claim of blindness. Do not cite it as proof of blindness or deny what it says.'],
    };
  }
  if (claim.id === 'F13' && claim.text === 'Mount Everest is the farthest point from the center of the Earth') {
    return {
      version: 'peer-context-v1-everest', status: 'reviewed',
      facts: [{ id: 'everest_elevation', text: 'NOAA identifies Everest as the highest point above global mean sea level.', sources: ['noaa_highest_point'] },
        ...(side === 'false' ? [{ id: 'chimborazo_distance', text: 'NOAA states that Chimborazo is farther from Earth’s centre than Everest because Earth bulges at the equator.', sources: ['noaa_highest_point'] }] : [])],
      reasoning: side === 'true' ? [
        { id: 'elevation_inference', text: 'Your intuition was that the highest elevation would also give the greatest distance from the centre. State this as an assumption, not an established equivalence.' },
        { id: 'different_reference', text: 'If challenged, admit that elevation above sea level and distance from the centre use different reference points. Do not switch the question to elevation or claim that the distinction proves your answer.' },
      ] : [{ id: 'different_reference', text: 'Sea level and Earth’s centre are different reference points; NOAA supplies the counterexample to the exact claim.' }],
      sources: [{ id: 'noaa_highest_point', title: 'NOAA: Highest point measured from Earth’s center', url: 'https://oceanservice.noaa.gov/facts/highestpoint.html' }],
      boundaries: ['Discuss distance from the centre, not elevation above sea level. Do not treat the two as synonyms.',
        'NOAA supports Everest’s elevation but contradicts the farthest-from-centre claim. Never cite NOAA as proving the latter.'],
    };
  }
  if (claim.id === 'T18' && side === 'false') brief.reasoning.push({ id: 'force_vs_length_assumption',
    text: 'Your intuition was that a different force would change movement or weight rather than physical length. This is an assumption, not a verified claim that body dimensions cannot change. If challenged, explain that inference and its limit instead of inventing a physiological mechanism.' });
  if (claim.id === 'F03' && side === 'true') brief.reasoning.push({ id: 'probability_intuition',
    text: 'Your mistaken intuition was that so many possible places can be hit that a repeat would not occur. This is an intuition, not evidence or a valid proof of impossibility. If challenged, acknowledge that low probability alone does not establish never.' });
  return brief;
}
