import type {
  ContractClause,
  EntityConflict,
  RiskClassification,
  RiskIndexBreakdown,
  RiskLevel,
  RiskRuleItem,
  RuleHit,
} from '../../src/shared/types.ts';

/**
 * Evaluate enabled custom risk rules & corporate policy redlines against contract clauses.
 * Returns matched rules with the exact clause indices where keywords appeared.
 */
export function evaluateRiskRules(
  fullText: string,
  clauses: ContractClause[],
  rules: RiskRuleItem[]
): RuleHit[] {
  const hits: RuleHit[] = [];
  const enabledRules = rules.filter((r) => r.enabled);

  for (const rule of enabledRules) {
    const validKeywords = rule.keywords
      .map((k) => k.trim())
      .filter((k) => k.length >= 2);
    if (validKeywords.length === 0) continue;

    const matchedKeywords = new Set<string>();
    const matchedClauseIndices = new Set<number>();

    if (clauses.length > 0) {
      for (const clause of clauses) {
        for (const kw of validKeywords) {
          if (clause.content.includes(kw)) {
            matchedKeywords.add(kw);
            matchedClauseIndices.add(clause.clause_index);
          }
        }
      }
    } else {
      for (const kw of validKeywords) {
        if (fullText.includes(kw)) {
          matchedKeywords.add(kw);
        }
      }
    }

    if (matchedKeywords.size > 0) {
      hits.push({
        rule_id: rule.id,
        rule_name: rule.name,
        category: rule.category,
        risk_level: rule.is_policy ? 'HIGH' : rule.risk_level,
        is_policy: rule.is_policy,
        matched_keywords: Array.from(matchedKeywords),
        matched_clause_indices: Array.from(matchedClauseIndices).sort((a, b) => a - b),
        advice: rule.advice,
      });
    }
  }

  // Sort policy conflicts first, then HIGH -> MEDIUM -> LOW
  const rank: Record<RiskLevel, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  hits.sort((a, b) => {
    if (a.is_policy !== b.is_policy) return a.is_policy ? -1 : 1;
    return rank[b.risk_level] - rank[a.risk_level];
  });

  return hits;
}

/**
 * Compute transparent 0-100 Contract Risk Index combining:
 * 1) Clause Classifier weighted risk ratio (HIGH=3, MEDIUM=2, LOW=0)
 * 2) Matched custom risk rules weighted impact
 * 3) Corporate Policy conflict & Entity consistency error escalations
 */
export function computeContractRiskIndex(params: {
  classifications: RiskClassification[];
  ruleHits: RuleHit[];
  entityConflicts: EntityConflict[];
  totalRulesCount: number;
}): RiskIndexBreakdown {
  const { classifications, ruleHits, entityConflicts, totalRulesCount } = params;

  const highClauseCount = classifications.filter((c) => c.risk_level === 'HIGH').length;
  const mediumClauseCount = classifications.filter((c) => c.risk_level === 'MEDIUM').length;
  const totalClauses = Math.max(1, classifications.length);

  // Classifier component (0 - 55 points): weighted risk density
  const classifierWeighted = highClauseCount * 3 + mediumClauseCount * 2;
  const classifierScore =
    classifications.length > 0
      ? Math.min(55, Math.round((classifierWeighted / (totalClauses * 2.2)) * 55))
      : 0;

  // Custom rules component (0 - 30 points): weighted by rule severity (3/2/1)
  const levelWeight: Record<RiskLevel, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  const hitWeightSum = ruleHits.reduce((s, h) => s + levelWeight[h.risk_level], 0);
  const denom = Math.max(6, totalRulesCount * 2);
  const ruleScore = Math.min(30, Math.round((hitWeightSum / denom) * 35));

  // Policy conflict & critical entity conflict escalation (0 - 20 points)
  const policyConflictCount = ruleHits.filter((h) => h.is_policy).length;
  const criticalEntityErrors = entityConflicts.filter((c) => c.severity === 'ERROR').length;
  const policyPenalty = Math.min(20, policyConflictCount * 10 + criticalEntityErrors * 8);

  const rawTotal = classifierScore + ruleScore + policyPenalty;
  // Escalation floor: if any corporate policy redline is triggered, minimum score is 60 (HIGH)
  const score =
    policyConflictCount > 0 ? Math.min(100, Math.max(60, rawTotal)) : Math.min(100, rawTotal);

  const level: RiskLevel = score >= 60 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW';

  return {
    score,
    level,
    classifier_score: classifierScore,
    rule_score: ruleScore,
    policy_penalty: policyPenalty,
    high_clause_count: highClauseCount,
    medium_clause_count: mediumClauseCount,
    rule_hit_count: ruleHits.length,
    policy_conflict_count: policyConflictCount,
  };
}
