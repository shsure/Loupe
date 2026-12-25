# Scoring

## Tenets

- Each question scores 0, 0.5 or 1, using the descriptions in the tenet file.
- Every score needs evidence: an element, a place in a screenshot, a line of source, a scanner result, or an answer from the team.
- No evidence means "not assessed". The question leaves both the score and the total. It never counts as 0, 0.5 or 1.
- Something missing from one screen may exist on another. Score 0 for an absence only if this screen is where it has to appear. Otherwise the question is "not assessed".
- A tenet's score is the sum of its scored questions over their number, such as `1.5 / 3`. If some questions were left out, say how many: `1 / 2, 1 not assessed`.
- A tenet with no scored question is "not assessed", with the reason.
- Do not add tenets into one overall score. It would hide what matters.
- Items under "Record, but do not score" are notes.

## Evidence from the team

Label it "stated by the team". It is what they said, not something the review saw. If the screen contradicts it, report both.

## WCAG

- A WCAG failure is pass or fail, never a score. It is listed first and is never averaged into a tenet.
- Report a failure only when the evidence shows one. If you suspect it but can't tell, put it under "Needs a person" as a question someone can answer.
- "No failures found" describes what was checked. It never means the page passes WCAG.
