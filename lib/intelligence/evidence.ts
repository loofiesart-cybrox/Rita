import type {
  EvidenceConfidence,
  EvidencedValue,
  EvidenceMeta,
} from '@/types';

export function verifiedFact<T>(
  value: T,
  source: string,
  retrievedAt = new Date().toISOString(),
  confidence: EvidenceConfidence = 'high',
  limitations?: string
): EvidencedValue<T> {
  return {
    value,
    evidence: {
      classification: 'verified_fact',
      source,
      retrievedAt,
      confidence,
      ...(limitations ? { limitations } : {}),
    },
  };
}

export function inferredPattern<T>(
  value: T,
  source = 'Rita Rules Engine',
  retrievedAt = new Date().toISOString(),
  confidence: EvidenceConfidence = 'medium',
  limitations?: string
): EvidencedValue<T> {
  return {
    value,
    evidence: {
      classification: 'inferred_pattern',
      source,
      retrievedAt,
      confidence,
      ...(limitations ? { limitations } : {}),
    },
  };
}

export function unavailableEvidence<T>(
  source: string,
  limitations: string,
  retrievedAt = new Date().toISOString()
): EvidencedValue<T> {
  return {
    value: null,
    evidence: {
      classification: 'unavailable',
      source,
      retrievedAt,
      confidence: 'low',
      limitations,
    },
  };
}

export function buildEvidenceMeta(
  classification: EvidenceMeta['classification'],
  source: string,
  confidence: EvidenceConfidence,
  retrievedAt = new Date().toISOString(),
  limitations?: string
): EvidenceMeta {
  return {
    classification,
    source,
    retrievedAt,
    confidence,
    ...(limitations ? { limitations } : {}),
  };
}
