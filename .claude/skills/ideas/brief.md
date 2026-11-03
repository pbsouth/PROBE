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

## What to avoid

The existing pool is already heavy on encyclopedia trivia (bones in the body, tallest buildings, longest rivers, keys on a piano, planets). Do not add more of that. Read `existing.txt` (path below) and do not repeat or closely echo anything in it.

Also avoid:
- Answers that are not typable names (rank items must be things a person can type in a few seconds: "Taylor Swift", not "the 2019 album by...").
- Lists where nobody could name more than one item.
- Lists where the order is arbitrary, or the data is so contested that no source could settle it.
- Anything grim as a game: disasters by death toll, crimes, disease mortality, wars by casualties, suicide. Also anything sneering at a group of people, or politically charged.
- Opening most of your ideas the same way. At most a quarter of your ideas may start with "Biggest", "Most" or "Highest". Vary the shape of the question.

## Facts

These are unverified sketches. A later step checks every kept idea against a real source, so do not spend time verifying unless your lens says to. But do not knowingly invent. Give your honest best recollection. If you are unsure of the number or the order, still include the idea if it is fun, and set `"shaky": true`. An idea with shaky facts is fine. A made-up fact presented as solid is not.

Prefer things that do not change month to month, but do not throw out a great idea because it needs a refresh.

## Format

Write one JSON file: an array of objects. Each object is one of:

```json
{"kind":"rank","q":"Pizza toppings Americans order most","five":["Pepperoni","Sausage","Mushrooms","Extra cheese","Onions"],"hook":"Everyone is sure about #1. The fight is over #2.","theme":"everyday","difficulty":"easy","shaky":true}
```

```json
{"kind":"estimate","q":"How many hours does the average person spend on the toilet in a lifetime?","answer":"3 months","hook":"An alien would find this baffling.","theme":"body","difficulty":"medium","shaky":true}
```

Fields:
- `kind`: "rank" or "estimate".
- `q`: the question as a player would read it. Rank: at most 44 characters, plain ASCII, and it must say what #1 is. Estimate: at most 72 characters, plain ASCII.
- `five`: rank only. Exactly five names in rank order.
- `answer`: estimate only. A short string with the number and unit.
- `hook`: one short line, under 90 characters, saying why it is fun or what the surprise is. Write like a person. No "This one's a banger". No em dashes.
- `theme`: one of geography, space, science, nature, body, history, culture, sports, everyday, records.
- `difficulty`: easy, medium, hard.
- `shaky`: true when you are unsure of the facts. Omit otherwise.
- `source`: optional. A URL or a named source, if you actually have one.

Validate your file parses as JSON before you finish: `python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(len(d))" <file>`.

Your final message is one line: how many ideas you wrote and the rank/estimate split.

## Paths

- Existing prompts, one per line: `<scratchpad>/existing.txt`
- Write your file to: `<scratchpad>/ideas/<lens>.json`

Do not touch anything under /Users/peter/PROBE.
