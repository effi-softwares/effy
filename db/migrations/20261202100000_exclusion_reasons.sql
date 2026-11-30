-- Pilot fix 18: the planner's exclusion reasons, as the code has them. The baseline listed eight; 093 added
-- vehicle_check_due / vehicle_unsafe in code only, so a planning pass with the daily vehicle check on would have failed
-- writing them. And vehicle_papers_expired is new: an expired registration, insurance or roadworthy.

-- +goose Up
ALTER TABLE public.assignment_exclusion DROP CONSTRAINT assignment_exclusion_reason_check;
ALTER TABLE public.assignment_exclusion ADD CONSTRAINT assignment_exclusion_reason_check CHECK (reason = ANY (ARRAY[
    'not_on_duty', 'not_employable', 'licence_expired', 'no_vehicle', 'not_cleared', 'no_refrigeration', 'over_capacity',
    'cannot_meet_deadline', 'vehicle_check_due', 'vehicle_unsafe', 'vehicle_papers_expired']));

-- +goose Down
DELETE FROM public.assignment_exclusion WHERE reason IN ('vehicle_check_due', 'vehicle_unsafe', 'vehicle_papers_expired');
ALTER TABLE public.assignment_exclusion DROP CONSTRAINT assignment_exclusion_reason_check;
ALTER TABLE public.assignment_exclusion ADD CONSTRAINT assignment_exclusion_reason_check CHECK (reason = ANY (ARRAY[
    'not_on_duty', 'not_employable', 'licence_expired', 'no_vehicle', 'not_cleared', 'no_refrigeration', 'over_capacity',
    'cannot_meet_deadline']));
