DO $block$ DECLARE definition text; BEGIN
 SELECT pg_get_functiondef('public.save_team_entry(text,text,text,date,date,text,text,uuid)'::regprocedure) INTO definition;
 IF position('IF NOT public.is_team_member()' in definition)=0 THEN RAISE EXCEPTION 'Unexpected team function definition'; END IF;
 definition:=replace(definition,'IF NOT public.is_team_member()', 'p_id:=NULLIF(p_id,''''); IF NOT public.is_team_member()');
 definition:=replace(definition, 'IF p_kind NOT IN', 'IF p_kind IS NULL OR p_name IS NULL OR p_start IS NULL OR p_end IS NULL OR p_note IS NULL OR p_location IS NULL OR p_kind NOT IN');
 EXECUTE definition;
 SELECT pg_get_functiondef('public.review_team_leave(text,integer,text)'::regprocedure) INTO definition;
 definition:=replace(definition,'IF p_decision NOT IN','IF p_revision IS NULL OR p_decision IS NULL OR p_decision NOT IN');
 EXECUTE definition;
END $block$;