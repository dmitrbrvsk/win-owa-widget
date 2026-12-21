# Input is the latest attempt of each job, including jobs kept by a partial rerun.
def seconds:
  if .started_at and .completed_at then
    ((.completed_at | fromdateiso8601) - (.started_at | fromdateiso8601)) | [., 0] | max
  else null end;

def duration:
  if . == null then "—"
  elif . < 60 then "\(.)s"
  else "\(. / 60 | floor)m \(. % 60)s" end;

def clean_name: sub("@[0-9a-f]{40}"; "") | gsub("[|\r\n]"; " ");

.jobs | map(select(.name != "Build timings")) | sort_by(.started_at) |
[.[] | select(.conclusion != "skipped" and .started_at and .completed_at)] as $finished |
"## Build timings",
"",
(if ($finished | length) > 0 then
  ({started_at: ($finished | map(.started_at) | min), completed_at: ($finished | map(.completed_at) | max)} |
    "**Elapsed from first job to last:** \(seconds | duration)") +
  " · **Combined runner time:** \($finished | map(seconds) | add | duration)"
else empty end),
"",
"| Job | Result | Duration | Longest step |",
"| --- | --- | ---: | --- |",
(.[] |
  ([.steps[]? | select(.conclusion != "skipped" and .completed_at)] | max_by(seconds)) as $slowest |
  (if $slowest then ($slowest | "\(.name | clean_name) (\(seconds | duration))") else "—" end) as $step |
  "| \(.name | clean_name) | \(.conclusion // .status) | \(if .conclusion == "skipped" then "—" else seconds | duration end) | \($step) |"),
"",
"Job durations exclude queue time. Parallel jobs overlap. This report excludes its own job.",
"",
(.[] | select(.steps | length > 0) |
  "<details><summary>\(.name | clean_name)</summary>",
  "",
  "| Step | Result | Duration |",
  "| --- | --- | ---: |",
  (.steps[] | select(.conclusion != "skipped") |
    "| \(.name | clean_name) | \(.conclusion // .status) | \(seconds | duration) |"),
  "",
  "</details>",
  "")
