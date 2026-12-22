# TEST database notes (shemer-projects-TEST)

Where the TEST database differs from the files in this folder, so the two do not drift silently.

- 23.12.2026: TEST had migrations up to 13 only. 14, 15, 16, 17, 18, 19_bridge_computer, 19_exits_one_rule, 21 and 22
  were applied to TEST on that date, in that order. 20_storage_survey is not on TEST (it lives on the branch
  claude/storage-survey, not in this folder on main).
- 18_business_form on TEST: TEST's `projects.set_details` is the version from 13 and has no comment line
  `-- a storage project: its own form only` before the storage branch. On TEST the business branch was therefore
  inserted before the line `if v_row.type_code = 'storage' then`. The result is the same function body apart from that
  one comment.
