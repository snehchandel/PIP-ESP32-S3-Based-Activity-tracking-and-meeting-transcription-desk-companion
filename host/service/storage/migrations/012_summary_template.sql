-- 012: the summary format chosen for a meeting (meetings/templates.py). NULL = the user's default format.
ALTER TABLE meetings ADD COLUMN summary_template TEXT
