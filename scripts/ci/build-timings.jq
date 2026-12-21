# GitHub copies successful jobs into partial reruns with new ids but their original timestamps.
# Count each execution once and never include the gap between attempts in elapsed time.
def seconds:
  if .started_at and .completed_at then
    ((.completed_at | fromdateiso8601) - (.started_at | fromdateiso8601)) | [., 0] | max
  else null end;

def duration:
  if . == null then "—"
  elif . < 60 then "\(.)s"
  else "\(. / 60 | floor)m \(. % 60)s" end;

def clean_name: sub("@[0-9a-f]{40}"; "") | gsub("[|\r\n]"; " ");

def elapsed:
  if length == 0 then 0 else
    {started_at: (map(.started_at) | min), completed_at: (map(.completed_at) | max)} | seconds
  end;

[.[].jobs[] | select(.name != "Build timings")] as $jobs |
[$jobs[] | select(.conclusion != "skipped" and .started_at and .completed_at)]
| group_by([.name, .started_at, .completed_at]) | map(min_by(.run_attempt)) as $all |
[$all[] | select(.run_attempt == $attempt)] as $current |
($current | sort_by(.started_at)) |
"## Build timings",
"",
"**Attempt #\($attempt)** · Elapsed: \($current | elapsed | duration) · Runner time: \($current | map(seconds) | add // 0 | duration)",
"",
"**All attempts** · Elapsed: \($all | group_by(.run_attempt) | map(elapsed) | add // 0 | duration) · Runner time: \($all | map(seconds) | add // 0 | duration)",
"",
"Only jobs executed in this attempt are shown. Totals exclude this report and time between attempts.",
"",
"| Job | Result | Duration | Longest step |",
"| --- | --- | ---: | --- |",
(.[] |
  ([.steps[]? | select(.conclusion != "skipped" and .completed_at)] | max_by(seconds)) as $slowest |
  (if $slowest then ($slowest | "\(.name | clean_name) (\(seconds | duration))") else "—" end) as $step |
  "| \(.name | clean_name) | \(.conclusion // .status) | \(seconds | duration) | \($step) |"),
"",
"Job durations exclude queue time. Parallel jobs overlap.",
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
