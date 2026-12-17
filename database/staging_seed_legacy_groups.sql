BEGIN;

CREATE SCHEMA IF NOT EXISTS staging;

-- Seed/normalize regions
INSERT INTO staging.regions (region_name, country) VALUES
    ('United Kingdom', 'United Kingdom')
ON CONFLICT (region_name) DO NOTHING;

INSERT INTO staging.branches (branch_name, region_id, city, branch_type, address, is_active)
VALUES
    ('Coventry', (SELECT id FROM staging.regions WHERE region_name = 'United Kingdom'), 'Coventry', 'Satellite', NULL, TRUE),
    ('Glory', (SELECT id FROM staging.regions WHERE region_name = 'United Kingdom'), 'Glory', 'Satellite', NULL, TRUE),
    ('High Wycombe', (SELECT id FROM staging.regions WHERE region_name = 'United Kingdom'), 'High Wycombe', 'Satellite', NULL, TRUE),
    ('London', (SELECT id FROM staging.regions WHERE region_name = 'United Kingdom'), 'London', 'Satellite', NULL, TRUE),
    ('Unknown', (SELECT id FROM staging.regions WHERE region_name = 'United Kingdom'), 'Unknown', 'Satellite', NULL, TRUE)
ON CONFLICT (branch_name, region_id) DO NOTHING;

INSERT INTO staging.departments (department_name, description, is_active)
VALUES
    ('Careers', 'Migrated from legacy groups data', TRUE),
    ('Children Ministry', 'Migrated from legacy groups data', TRUE),
    ('Choir', 'Migrated from legacy groups data', TRUE),
    ('Evangelism', 'Migrated from legacy groups data', TRUE),
    ('Media', 'Migrated from legacy groups data', TRUE),
    ('Men', 'Migrated from legacy groups data', TRUE),
    ('Prayer', 'Migrated from legacy groups data', TRUE),
    ('Team', 'Migrated from legacy groups data', TRUE),
    ('Usher', 'Migrated from legacy groups data', TRUE),
    ('Visitation', 'Migrated from legacy groups data', TRUE),
    ('Welfare', 'Migrated from legacy groups data', TRUE)
ON CONFLICT (department_name) DO NOTHING;

INSERT INTO staging.members (first_name, last_name, home_branch_id, membership_date, is_active, email, password_hash)
VALUES
    ('Legacy', 'Branch Lead - Coventry', (SELECT id FROM staging.branches WHERE branch_name = 'Coventry' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.coventry@staging.local', '!staging-placeholder!'),
    ('Legacy', 'Branch Lead - Glory', (SELECT id FROM staging.branches WHERE branch_name = 'Glory' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.glory@staging.local', '!staging-placeholder!'),
    ('Legacy', 'Branch Lead - High Wycombe', (SELECT id FROM staging.branches WHERE branch_name = 'High Wycombe' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.high-wycombe@staging.local', '!staging-placeholder!'),
    ('Legacy', 'Branch Lead - London', (SELECT id FROM staging.branches WHERE branch_name = 'London' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.london@staging.local', '!staging-placeholder!'),
    ('Legacy', 'Branch Lead - Unknown', (SELECT id FROM staging.branches WHERE branch_name = 'Unknown' LIMIT 1), CURRENT_DATE, TRUE, 'legacy.unknown@staging.local', '!staging-placeholder!')
ON CONFLICT (email) DO NOTHING;

INSERT INTO staging.fellowships (fellowship_name, fellowship_type, branch_id, description, is_active)
VALUES
    ('Kgroups', 'K-Groups', (SELECT id FROM staging.branches WHERE branch_name = 'London' LIMIT 1), 'Kgroups in London', TRUE),
    ('Kgroups', 'K-Groups', (SELECT id FROM staging.branches WHERE branch_name = 'Unknown' LIMIT 1), 'Kgroups in London', TRUE),
    ('Kgroups', 'K-Groups', (SELECT id FROM staging.branches WHERE branch_name = 'High Wycombe' LIMIT 1), 'Kgroups in London', TRUE),
    ('Kgroups', 'K-Groups', (SELECT id FROM staging.branches WHERE branch_name = 'Glory' LIMIT 1), 'Kgroups in London', TRUE)
ON CONFLICT (fellowship_name, branch_id) DO NOTHING;

INSERT INTO staging.branch_departments (branch_id, department_id, lead_member_id, deputy_member_id, start_date, is_active)
SELECT b.id, d.id, m.id, NULL, CURRENT_DATE, TRUE
FROM staging.branches b
CROSS JOIN staging.departments d
JOIN staging.members m ON m.home_branch_id = b.id AND m.is_active = TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM staging.branch_departments bd
    WHERE bd.branch_id = b.id
      AND bd.department_id = d.id
)
AND m.id = (
    SELECT id FROM staging.members
    WHERE home_branch_id = b.id AND is_active = TRUE
    ORDER BY id
    LIMIT 1
);

-- Legacy review records requiring manual validation before promotion to public
-- Count: 142
-- Events | branch=Unknown | description=
-- Admin Bristol | branch=Unknown | description=
-- Follow up Northampton | branch=Unknown | description=
-- Drama Kharis Phase 2 London | branch=Unknown | description=
-- Drama Nottingham | branch=Unknown | description=
-- Tech | branch=Unknown | description=
-- Marriage | branch=Unknown | description=
-- Uniform Croydon | branch=Unknown | description=
-- Styling Chatham | branch=Unknown | description=
-- Follow up Reading | branch=Unknown | description=
-- Drama Croydon | branch=Unknown | description=
-- Sound Nottingham | branch=Unknown | description=
-- Safeguarding | branch=Unknown | description=
-- Admin London | branch=Unknown | description=
-- Kharis London Baptism | branch=Unknown | description=
-- Follow up Kharis Phase 2 London | branch=Unknown | description=
-- Sanctuary Keepers Bristol | branch=Unknown | description=
-- Setup Chatham | branch=Unknown | description=
-- Sanctuary Keepers Croydon | branch=Unknown | description=
-- Live Visuals Croydon | branch=Unknown | description=

COMMIT;
