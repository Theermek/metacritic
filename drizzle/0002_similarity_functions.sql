-- Jaccard index of two arrays treated as sets (0 when both are empty).
CREATE OR REPLACE FUNCTION array_jaccard(a anyarray, b anyarray) RETURNS real
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN coalesce(cardinality(a), 0) = 0 OR coalesce(cardinality(b), 0) = 0 THEN 0::real
    ELSE (
      SELECT count(*) FROM (SELECT unnest(a) INTERSECT SELECT unnest(b)) i
    )::real / (
      SELECT count(*) FROM (SELECT unnest(a) UNION SELECT unnest(b)) u
    )::real
  END
$$;
