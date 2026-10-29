-- =============================================================================
-- The street address of the position recorded with each work event.
--
-- Looked up from the coordinates when the event is received, so a supervisor
-- reads "Ayala Avenue, Bel-Air, Makati" rather than a pair of numbers. Null when
-- the lookup was unavailable or the event had no position; the coordinates
-- remain the record of where it happened.
-- =============================================================================

ALTER TABLE work_events ADD COLUMN address VARCHAR(300);
