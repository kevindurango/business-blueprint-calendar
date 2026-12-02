SELECT rule, actual = expected AS passed
-- Run with an authenticated or service-role database session.
-- Every row must return passed=true; exercises the live database membership rule.
FROM (VALUES
 ('verified company address gets team access', public.is_verified_team_email('member@businessblueprint.com', true), true),
 ('unconfirmed company address gets no team access', public.is_verified_team_email('member@businessblueprint.com', false), false),
 ('verified external address gets no team access', public.is_verified_team_email('member@gmail.com', true), false),
 ('company subdomain gets no team access', public.is_verified_team_email('member@other.businessblueprint.com', true), false),
 ('lookalike company domain gets no team access', public.is_verified_team_email('member@businessblueprint.com.example.org', true), false),
 ('case-insensitive company domain works', public.is_verified_team_email('member@BUSINESSBLUEPRINT.COM', true), true),
 ('missing email gets no team access', public.is_verified_team_email(NULL, true), false),
 ('malformed multi-at address gets no team access', public.is_verified_team_email('member@businessblueprint.com@evil.test', true), false)
) AS cases(rule, actual, expected);