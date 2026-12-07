# Backlog

Ideas that belong after the milestones in `docs/plan.md`, or that came up and were left out on purpose.

- **Smarter suggestions.** Beyond "hasn't featured for a while": balance across the week, season, what's already in the fridge, how long a dish takes on a weekday, what a given cook likes to make.
- **Fill a day or a whole range with suggestions** in one action, then adjust.
- **Leftovers and pantry.** Carry what was left over from one shop into the next plan. Link a leftovers entry to the day the dish was cooked, and scale that cook's servings to cover it.
- **Copy a day or a week** to another date.
- **Repetition hints** in the plan view, such as marking a dish that appears twice in the range.
- **Importing dishes** from a URL or from Kifli's recipe catalogue.
- **Photos and tags** on dishes.
- **Sharing the plan** with the rest of the team: invite a second account into the household (households exist from milestone 5), or a read-only link.
- **Open sign-up**, or managing the list of allowed emails from the UI (milestone 6 uses a fixed list).
- **Mass, volume and piece conversion** ("1 egg = 50 g").
- **Shopping list without Kifli**: sum the plan's ingredients into a plain list. Until milestone 8 the hosted app has no other way to say what to buy.
- **Move or drag a dish** between slots in the plan.
- **Undo** after removing a dish or clearing a slot.
- **Leftovers from an ordered day** (milestone 3): the leftovers picker also offers dishes from days whose shopping was already ordered.
- **Small cleanups left from milestone 1.** Plan date parameters accept a datetime string instead of a 422; the sheet close and "Eltávolítás innen" buttons are under 40px; the reason text in a disabled leftovers row is misaligned; `recipe_meals` has no index on `meal_id`.
- **Show how an override differs** from the dish's list (milestone 2 only marks that it differs).
