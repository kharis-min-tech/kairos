-- 0071: the `concerns` notification category.
--
-- Welfare and safeguarding concerns are raised on member_followups and until
-- now dispatched nothing at all: the inbox was pull-only, so a concern reached
-- nobody until someone chose to open the tab. The new category carries those
-- two events.
--
-- Its own category rather than a corner of `lifecycle` because it must arrive
-- immediately and must not be switchable off, and `lifecycle` is neither.
-- Both CHECK constraints below enumerate the categories, so both must widen or
-- every insert of a concern row fails at the database rather than in code.

ALTER TABLE notification_preferences DROP CONSTRAINT IF EXISTS notification_preferences_category_check;
ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_category_check
  CHECK (category IN ('security','workflow','lifecycle','forms','rota','uniform','dept_recruitment','concerns'));

ALTER TABLE notification_events DROP CONSTRAINT IF EXISTS notification_events_category_check;
ALTER TABLE notification_events ADD CONSTRAINT notification_events_category_check
  CHECK (category IN ('security','workflow','lifecycle','forms','rota','uniform','dept_recruitment','concerns'));
