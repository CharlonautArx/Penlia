ALTER TABLE p1_gathering_members
  ADD COLUMN unavailable_votes uuid[] NOT NULL DEFAULT '{}';

ALTER TABLE p1_gatherings
  ADD COLUMN ballot_totals jsonb,
  ADD COLUMN finalized_at timestamptz;

ALTER TABLE p1_events ADD COLUMN payload jsonb;

-- Older sealed ballots still retain their original affirmative totals.
UPDATE p1_gatherings g SET ballot_totals=(
  SELECT jsonb_object_agg(o.id, jsonb_build_object(
    'availableCount', (SELECT count(*) FROM p1_gathering_members m WHERE m.gathering_id=g.id AND o.id=ANY(m.votes)),
    'unavailableCount', 0))
  FROM p1_gathering_options o WHERE o.gathering_id=g.id
)
WHERE g.ballot_closed;
