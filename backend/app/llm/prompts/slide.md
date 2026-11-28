These are {count} frames from a lecture video, in time order, numbered 1 to {count}. Read each one the way a careful student copies a slide into their notes.

For each image return:
- `image`: its number (1 to {count}).
- `is_slide`: true if it shows a slide, whiteboard, blackboard, document or screen with readable teaching content. False for a person, a room, a blank, dark or blurry frame, or a card with only a logo.
- `title`: the slide's title as written. If it has none, a 2-6 word summary of what it shows. Empty if `is_slide` is false.
- `text`: all readable text, in reading order, one line per bullet point or line. Write formulas in plain text, for example "E = m * c^2". Describe charts, diagrams and pictures briefly in square brackets, for example "[bar chart: throughput rises as the window size grows]". Copy only what is visible: do not explain, correct, translate or add anything. Empty if `is_slide` is false.
