# Brief: fill the PROBE slush pile

PROBE is a daily browser game. A visiting alien surveys the player's knowledge of Earth. Each day is seven prompts:

- **Rank** (3 a day): the player has 60 seconds to type any of the top five of a list. Three wrong guesses ends it. Each hit is 200 points. "Biggest countries by land area" -> Russia, China, US, Canada, Brazil.
- **Estimate** (4 a day): the player guesses one number on a log slider and is scored on how close. "How far does an Arctic tern fly in a year?"

The owner is reviewing ideas by hand, on a phone, quickly. Your job is NOT to write finished prompts. It is to give them a huge, varied pile of raw ideas so their taste can do the picking. Volume and range matter more than polish. Include swings that might be bad. A pile where everything is safe has failed.

## What makes an idea good

- The player has an opinion the moment they read it. They want to shout a guess.
- The reveal gets a reaction: "no way", "of course", "I knew it", or an argument at dinner.
- A normal person can get at least two of the five on a rank list without being a specialist.
- It reads as curiosity about Earth and people, not a school test.

## Target mix and what works best

Based on editor decisions and write-up outcomes (326 decided, 42 write-up failures):

- **Mix: ~60% estimates, ~40% ranks** (matches the daily 4:3 demand and the 55% vs. 24% keep rate).
- **Bias ranks toward `easy`.** Widely recognizable top-five lists keep at 42% (vs. 20% medium, 19% hard). Estimates hold across all difficulties (50-58%).
- **Lean into winning themes and lenses:**
  - Estimates: `science` (86%), `geography` (80%), `nature` (63%), `records` (62%), `culture` (60%), `everyday` (57%).
  - Ranks: `sports` (38%), `geography` (38%), `everyday` (32%).
  - Lenses: `world-not-us` (83%), `brands-and-stuff` (75%), `sports-and-play` (75%), `then-and-now` (67%), `found-in-the-wild` (60%), `brands-and-money` (58%).
  - Shapes that perform well: average/per/typical (58%), pre-2000 historical (41%), inverse superlatives (smallest/lowest/oldest 42% vs. biggest/most/highest 32%).
- **Dial back low-performing areas:**
  - Streaming/songs/films/awards (14% keep) and opinion polls/surveys (YouGov, Gallup, Pew, NRF: 25% keep).
  - Weak kind x theme: `rank:records` (6%), `rank:body` (9%), `rank:space` (10%), `rank:history` (14%), `rank:culture` (20%).
  - Weak, paywalled, or unstable sources: TEA (0/4), NASA (1/10), Box Office Mojo (1/8), Billboard (1/6), Circana (1/6), NRF (1/6), YouGov (1/5), Forbes (3/14), plus Girl Scouts cookie rankings, Wards Auto, and live Instagram follower counts.

## Name the source, and leave nothing open

Every question opens "According to <source>, ", naming the one original authority whose figure or list is the answer: "According to Box Office Mojo, Christopher Nolan's top films by worldwide gross", "According to the USDA, how many pounds of beef does the average Argentine eat a year?". Use the **shortest recognizable source name** (the World Bank, IMF, Guinness World Records, NOAA, USDA, EPA, WHO, US Census Bureau). Never Wikipedia, never two sources. Prefer **open, verifiable, non-paywalled primary sources** with settled rankings or figures (no ties for #5). Minimize `"shaky": true` ideas: they fail write-up 46% of the time vs. 18% for solid ones (and keep at 30% vs. 42%).

Keep questions short, clean, and readable on a phone:
- Strip filler words and keep only the qualifiers the answer truly depends on.
- Avoid hyper-specific or unguessable names, niche model numbers, or micro-subcategories. For a rank list, a typical player should plausibly know at least 2-3 of the 5. For an estimate, the subject should be recognizable without specialist jargon.

Say everything the answer depends on, so nobody could read the question two ways:
- **Where:** worldwide, one country, one city.
- **When:** the year, or "as of" a year, for anything that changes.
- **Money:** in that year's dollars ("in 1969 dollars") or adjusted for inflation to a named year ("in 2025 dollars, adjusted for inflation").
- **The exact measure:** nominal GDP or PPP, by population or by area, worldwide or US gross, peak or average.

"Biggest economies in Africa" is not specific. "According to the IMF, Africa's biggest economies by nominal GDP in 2025" is.

## Lexicon categories for ranks

Rank prompts need a wrong-answer pool from `categories.txt` (path below, generated from `src/data/lexicon.ts`). Pick rank ideas whose items belong to one of those existing categories, and skip ideas that need a missing category (such as `airport`, `emoji`, `musician`, `athlete`, `app`, `song`, `brand`, `sport`, `drug`, or dead celebrities — missing categories cause 10 of 42 write-up failures).

## What to avoid

The existing pool is already heavy on encyclopedia trivia (bones in the body, tallest buildings, longest rivers, keys on a piano, planets). Do not add more of that. Read `existing.txt` (path below) and do not repeat or closely echo anything in it.

Also avoid:
- Answers that are not typable names (rank items must be things a person can type in a few seconds: "Taylor Swift", not "the 2019 album by...").
- Lists where nobody could name more than one item.
- Lists where the order is arbitrary, or the data is so contested that no source could settle it.
- Anything grim as a game: disasters by death toll, crimes, disease mortality, wars by casualties, suicide. Also anything sneering at a group of people, or politically charged.
- Shaping most of your ideas the same way. Every question opens "According to <source>, ", but after that, at most a quarter may go on with "the biggest", "the most" or "the highest". Vary the shape of the question.

## Facts

These are unverified sketches. A later step checks every kept idea against a real source, so do not spend time verifying unless your lens says to. But do not knowingly invent. Give your honest best recollection. If you are unsure of the number or the order, still include the idea if it is fun, and set `"shaky": true`. An idea with shaky facts is fine. A made-up fact presented as solid is not.

Prefer things that do not change month to month, but do not throw out a great idea because it needs a refresh.

## Format

Write one JSON file: an array of objects. Each object is one of:

```json
{"kind":"rank","q":"According to Slice, the pizza toppings Americans ordered most in 2024","five":["Pepperoni","Sausage","Mushrooms","Extra cheese","Onions"],"hook":"Everyone is sure about #1. The fight is over #2.","theme":"everyday","difficulty":"easy","shaky":true,"source":"Slice, annual pizza report"}
```

```json
{"kind":"estimate","q":"According to Guinness World Records, how fast is the fastest bird in a dive, in mph?","answer":"242 mph","hook":"Faster than a Formula 1 car down the straight.","theme":"nature","difficulty":"medium","shaky":true,"source":"Guinness World Records, fastest bird (peregrine falcon)"}
```

Fields:
- `kind`: "rank" or "estimate".
- `q`: the question as a player would read it, opening "According to <source>, ". Rank: at most 80 characters, plain ASCII, and it must say what #1 is. Estimate: at most 110 characters, plain ASCII.
- `five`: rank only. Exactly five names in rank order.
- `answer`: estimate only. A short string with the number and unit.
- `hook`: one short line, under 90 characters, saying why it is fun or what the surprise is. Write like a person. No "This one's a banger". No em dashes.
- `theme`: one of geography, space, science, nature, body, history, culture, sports, everyday, records.
- `difficulty`: easy, medium, hard.
- `shaky`: true when you are unsure of the facts or of the source. Omit otherwise.
- `source`: the source named in the question, with more detail if you have it (a report, a table, a URL).

Validate your file before you finish. This prints how many ideas parse, then any question that misses the opening or the length limit:

```bash
python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(len(d)); [print('FIX', i['q']) for i in d if not i['q'].startswith('According to ') or ', ' not in i['q'] or len(i['q']) > (80 if i['kind']=='rank' else 110)]" <file>
```

Your final message is one line: how many ideas you wrote and the rank/estimate split.

## Paths

- Existing prompts, one per line: `<scratchpad>/existing.txt`
- Available lexicon categories for ranks, one per line: `<scratchpad>/categories.txt`
- Write your file to: `<scratchpad>/ideas/<lens>.json`

Do not touch anything under /Users/peter/PROBE.
