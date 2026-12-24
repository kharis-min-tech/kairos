-- ---------------------------------------------------------------------------
-- 0077 — DEPARTMENT CATALOGUE
--
-- `departments` is the church-wide catalogue: one row per department name,
-- nothing more than a name, a description and an icon key. What a branch
-- actually runs is `branch_departments`, which carries the lead, deputy,
-- probation days and dates. A branch has only what somebody opens there, and
-- nothing expects a branch to hold the full set: Reading can run 12 and Accra
-- 30. That is why the catalogue is deliberately generous — listing a name
-- costs a row and saves a branch pastor asking for one to be added before
-- they can open it.
--
-- Migrations created exactly one department before this one: `Follow-Up Team`
-- in 0052. The rest existed only in `seed.ts`, which never runs against
-- production. POST /api/departments/global exists but no screen on either
-- client calls it, so a migrations-only production would start with that
-- single row and no way to add another without hitting the API by hand.
--
-- These 37 names are the church's own list, supplied 22/12/2026. With the
-- `Follow-Up Team` row from 0052 that makes a catalogue of 38.
--
-- Two of these names are load-bearing in code, matched as exact strings:
--
--   * 'Admin' — the lead and deputy of a branch's Admin department resolve as
--     Branch Data Admin with no role grant at all (auth/service.ts), and its
--     active members can take attendance (attendance/service.ts) and capture
--     first-timers (forms/service.ts). Opening the Admin department in a
--     branch hands out real authority.
--   * 'Follow-Up Team' — followups/assignments-service.ts holds
--     `const FOLLOW_UP_TEAM = 'Follow-Up Team'` and joins on it to decide who
--     may assign on the branch follow-up queue.
--
-- The supplied list said "Follow Up", which is a different string. Seeding it
-- as written would leave production with two near-identical rows: the one the
-- code reads, and the one branches would actually join, whose lead is then
-- refused with "Only the Follow-Up Team lead or the branch Main Pastor can
-- assign follow-ups" and nothing in the app explaining why. So "Follow Up" is
-- deliberately NOT inserted here and the 0052 row stands as the only
-- follow-up department. The assertion at the foot of this file enforces that.
--
-- The deeper fix is that a permission boundary should not hang off a display
-- name anyone can edit. A stable `system_key` column on `departments` would
-- end both couplings; logged as a follow-up, not a blocker.
--
-- `icon_key` values are lucide-react names by convention. Nothing renders
-- them yet — the column is carried through the API and ignored by both
-- clients — so they are indicative, not contractual.
--
-- Idempotent via a LEFT JOIN anti-join rather than ON CONFLICT: 0052 records
-- that staging's schema was provisioned out-of-band, so a unique constraint
-- on department_name is not assumed to exist.
-- ---------------------------------------------------------------------------

INSERT INTO departments (department_name, description, icon_key)
SELECT v.department_name, v.description, v.icon_key
FROM (VALUES
  ('Admin', 'Branch operations: operational data, service-day registers, first-timer captures. Lead and deputy hold branch data admin authority.', 'clipboard'),
  ('Audio Messages', 'Recording, editing and distribution of sermon audio', 'audio-lines'),
  ('Careers', 'Career support, mentoring and professional development', 'briefcase'),
  ('Children''s Ministry', 'Sunday school and kids ministry', 'baby'),
  ('Data Protection', 'Data protection practice, subject requests and records of processing', 'shield-check'),
  ('Drama', 'Drama and stage performances', 'theater'),
  ('Evangelism', 'Outreach and street evangelism', 'megaphone'),
  ('Events', 'Planning and running church events', 'calendar'),
  ('Finance', 'Offerings, accounts and financial reporting', 'banknote'),
  ('First Admin', 'First-timer administration: capture, welcome packs and handover to follow-up', 'clipboard-check'),
  ('Graphic Design', 'Graphic design and print', 'palette'),
  ('Hospitality', 'Food, refreshments and guest care', 'coffee'),
  ('Host Team', 'First-time guest hosts', 'hand-wave'),
  ('K-Dancers', 'Dance ministry', 'footprints'),
  ('K-Group Admin', 'Administration of K-Groups: records, registers and reporting', 'users-round'),
  ('K-Music', 'Instrumentalists and the music team', 'music-4'),
  ('Marriage', 'Marriage ministry, preparation and couples'' support', 'heart-handshake'),
  ('Media', 'Video, livestream and visual media', 'video'),
  ('Membership Admin', 'Administration of the membership class programme', 'id-card'),
  ('Music/Choir', 'Vocal worship ministry', 'music'),
  ('New Believers', 'New convert care and discipleship', 'heart'),
  ('Photography', 'Photography and image library', 'camera'),
  ('Prayers', 'Prayer ministry and intercession', 'flame'),
  ('Protocol', 'Protocol, ministers'' care and platform order', 'shield'),
  ('Safeguarding', 'Safeguarding practice, training and concern handling', 'shield-alert'),
  ('Sanctuary Keepers', 'Cleaning and sanctuary preparation', 'sparkles'),
  ('Security', 'Site security and crowd safety', 'lock'),
  ('Service Coordination', 'Running the service: order, timings and platform coordination', 'list-checks'),
  ('Set Up', 'Setting up and clearing the venue', 'wrench'),
  ('Social Media', 'Online presence and content', 'share'),
  ('Sound', 'Audio engineering and mixing', 'headphones'),
  ('Spoken Word', 'Spoken word, poetry and compering', 'mic'),
  ('Tech', 'Technical infrastructure, equipment and IT support', 'cpu'),
  ('Uniform', 'Uniforms and departmental dress', 'shirt'),
  ('Ushers', 'Welcome, seating and order', 'users'),
  ('Wedding Ceremony Coordination', 'Coordination of wedding ceremonies held by the church', 'cake'),
  ('Welfare', 'Pastoral care and benevolence', 'hand-heart')
) AS v(department_name, description, icon_key)
LEFT JOIN departments d ON d.department_name = v.department_name
WHERE d.id IS NULL;

-- ── Assert the follow-up department is not duplicated ──────
--
-- assignments-service.ts joins on the literal 'Follow-Up Team'. If a future
-- catalogue change reintroduces 'Follow Up', or inserts a second row with the
-- matched name, the join stops identifying one department and the branch
-- follow-up queue starts refusing the wrong people. Both are caught here
-- rather than in production.
DO $$
DECLARE
  matched INTEGER;
  shadowed INTEGER;
BEGIN
  SELECT count(*) INTO matched
  FROM departments WHERE department_name = 'Follow-Up Team';

  IF matched <> 1 THEN
    RAISE EXCEPTION
      'Expected exactly one department named "Follow-Up Team" (the string followups/assignments-service.ts joins on), found %',
      matched;
  END IF;

  SELECT count(*) INTO shadowed
  FROM departments WHERE department_name = 'Follow Up';

  IF shadowed > 0 THEN
    RAISE EXCEPTION
      'A department named "Follow Up" exists. The code matches "Follow-Up Team"; a near-identical second row silently breaks follow-up assignment.';
  END IF;
END $$;

-- ── Assert the Admin department exists ─────────────────────
--
-- auth/service.ts derives Branch Data Admin from the lead and deputy of a
-- branch's Admin department by exact name. Without the catalogue row no
-- branch can open the department, so no branch can have a data admin, nobody
-- can take a register and nobody can capture a first-timer.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM departments WHERE department_name = 'Admin') THEN
    RAISE EXCEPTION
      'No department named "Admin". auth/service.ts matches that exact string to derive Branch Data Admin authority.';
  END IF;
END $$;
