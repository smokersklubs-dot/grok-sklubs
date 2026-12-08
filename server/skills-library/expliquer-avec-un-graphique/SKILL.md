---
name: Explain with a chart
description: The right chart in the reply (line, bars, pie, timeline) instead of a wall of numbers.
---

# Explain with a chart

Original Sklubot skill from the catalogue of ready-made skills.

## When to use it

When a reply holds numbers that compare, change over time, share a whole, or a schedule.

## How

1. Pick the form: change over time → line; compare items → bar; parts of a whole (8 at most) → pie or donut; tasks with dates → gantt.
2. Write the chart as a fenced block with the info string chart and one JSON object: type, title, labels, series (each with name and values, one number per label), optional x, y, unit and source; for a gantt, tasks with name, start and end as YYYY-MM-DD.
3. Give the source of the numbers in source; never invent them.
4. Keep it small: at most 24 labels, 4 series, 20 tasks.
5. Add one or two sentences on what the chart shows; do not repeat every number.
