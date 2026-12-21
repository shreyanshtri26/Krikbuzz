-- Add optional session/break note (e.g., "Tea Break", "Lunch", "Drinks") for live matches
ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS session_note text;
