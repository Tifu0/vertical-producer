/**
 * Claims a single due job. It is one statement on purpose: if two
 * runners (Worker and PC) compete, only one gets the row.
 */
export const CLAIM_JOB_SQL = `
UPDATE publish_jobs
SET lease_owner = :owner, lease_until = :lease_until
WHERE id = (
  SELECT id FROM publish_jobs
  WHERE executor = :executor AND next_attempt_at <= :now
    AND status IN ('queued','preparing','processing','publishing')
    AND (lease_until IS NULL OR lease_until < :now)
  ORDER BY next_attempt_at LIMIT 1)
RETURNING *`;
