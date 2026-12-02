import catalog from '../content/reviewed-claims.json' with { type: 'json' };

export function reviewedClaim(claim) {
  const entry = Object.hasOwn(catalog, claim?.id) ? catalog[claim.id] : null;
  return entry?.text === claim?.text ? entry : null;
}

export function reviewedBrief(claim, side) {
  const entry = reviewedClaim(claim);
  if (!entry) return null;
  const correct = (side === 'true') === entry.truth;
  return {
    status: 'reviewed',
    version: 'factual-sources-v1',
    facts: correct ? [{ id: 'verified_evidence', text: entry.evidence, sources: ['reviewed_source'] }] : [],
    sources: correct ? [{ id: 'reviewed_source', title: entry.source, url: entry.sourceUrl }] : [],
    reasoning: correct ? [
      { id: 'claim_scope', text: entry.scope },
    ] : [
      { id: 'tentative_assumption', text: entry.assumption },
      { id: 'evidence_limit', text: 'You can explain why you started with this judgment. If asked for evidence, acknowledge that the assumption does not verify the claim or refute the other answer.' },
    ],
    boundaries: [
      entry.scope,
      'Never present a mistaken intuition as a measured result or cite a source you were not supplied.',
      'Answer questions about evidence directly. Acknowledge a sound point without turning an assumption into counterevidence.',
    ],
  };
}
