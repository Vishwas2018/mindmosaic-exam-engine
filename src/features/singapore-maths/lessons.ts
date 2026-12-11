import type { ModelSpec, Where } from "./models";

/** [question, what is being counted, the model]. Answers are computed from the model (models.ts). */
export type LessonQuestion = readonly [prompt: string, unit: string, model: ModelSpec];

export interface Lesson {
  readonly id: string;
  readonly year: 3 | 4 | 5 | 6;
  readonly title: string;
  /** The concept, in short paragraphs a child reads first. */
  readonly idea: readonly string[];
  readonly example: LessonQuestion;
  readonly guided: readonly LessonQuestion[];
  readonly check: readonly LessonQuestion[];
}

const left = (whole: number, known: [string, number], find: string): ModelSpec => ({ kind: "missing-part", whole, known, find });
const join = (...parts: [string, number][]): ModelSpec => ({ kind: "whole", parts });
const gap = (big: [string, number], small: [string, number]): ModelSpec => ({ kind: "difference", big, small });
const more = (small: [string, number], extra: number, big: string): ModelSpec => ({ kind: "more", small, extra, big });
const both = (big: string, small: string, total: number, extra: number): ModelSpec => ({ kind: "total-difference", big, small, total, extra });
const share = (big: [string, number], small: [string, number]): ModelSpec => ({ kind: "share-equally", big, small });
type Part = [number, string?];
const parted = (b: [string, Part[]][], given: [Where, number], find: Where): ModelSpec => ({ kind: "units", bars: b, given, find });
/** Several bars, each one run of equal units. */
const bars = (b: [string, number][], given: [Where, number], find: Where): ModelSpec => parted(b.map(([label, n]) => [label, [[n]]]), given, find);
/** One bar cut into equal units. */
const bar = (label: string, parts: Part[], given: [Where, number], find: Where): ModelSpec => parted([[label, parts]], given, find);
const b = (index: number): Where => ({ bar: index });
const p = (part: number): Where => ({ bar: 0, part });
const moreThan = (longer: number, shorter: number): Where => ({ more: longer, than: shorter });

export const LESSONS: readonly Lesson[] = [
  {
    id: "y3-parts", year: 3, title: "Parts and wholes",
    idea: [
      "A bar can stand for a whole amount. Cut it into pieces and each piece is a part.",
      "If you know all the parts, add them to find the whole. If you know the whole and one part, take that part away to find the rest.",
    ],
    example: ["A farm has 52 hens. 18 are brown and the rest are white. How many hens are white?", "hens", left(52, ["brown", 18], "white")],
    guided: [
      ["A jar holds 45 beads. 20 are yellow and the rest are green. How many are green?", "beads", left(45, ["yellow", 20], "green")],
      ["Tia reads 26 pages on Saturday and 17 pages on Sunday. How many pages does Tia read altogether?", "pages", join(["Saturday", 26], ["Sunday", 17])],
      ["There are 60 seats on a bus. 38 are taken. How many seats are empty?", "seats", left(60, ["taken", 38], "empty")],
      ["A shop sells 34 pies, 21 rolls and 15 wraps. How many items does it sell altogether?", "items", join(["pies", 34], ["rolls", 21], ["wraps", 15])],
    ],
    check: [
      ["A box has 72 crayons. 29 are broken. How many are not broken?", "crayons", left(72, ["broken", 29], "not broken")],
      ["Omar plants 48 bean seeds and 36 pea seeds. How many seeds does Omar plant altogether?", "seeds", join(["bean", 48], ["pea", 36])],
      ["A ribbon is 100 cm long. Ivy cuts off 37 cm. How many centimetres are left?", "cm", left(100, ["cut off", 37], "left")],
      ["A library van lends 125 books in the morning and 68 in the afternoon. How many books is that altogether?", "books", join(["morning", 125], ["afternoon", 68])],
      ["A school hall has 210 chairs. 145 are stacked and the rest are set out. How many are set out?", "chairs", left(210, ["stacked", 145], "set out")],
    ],
  },
  {
    id: "y3-compare", year: 3, title: "How many more?",
    idea: [
      "To compare two amounts, draw two bars one above the other, starting at the same place.",
      "The gap at the end shows how many more. Subtract to find the gap. If you know the gap already, add it to the shorter bar to find the longer one.",
    ],
    example: ["Zara has 41 shells. Finn has 26 shells. How many more shells does Zara have?", "shells", gap(["Zara", 41], ["Finn", 26])],
    guided: [
      ["The red team scores 35 points. The blue team scores 19 points. How many more points does the red team score?", "points", gap(["Red", 35], ["Blue", 19])],
      ["Leo has 28 stickers. Amy has 15 more than Leo. How many stickers does Amy have?", "stickers", more(["Leo", 28], 15, "Amy")],
      ["A gum tree is 64 m tall. A wattle is 9 m tall. How many metres taller is the gum tree?", "m", gap(["Gum tree", 64], ["Wattle", 9])],
      ["A pen costs 45 cents. A ruler costs 38 cents more than the pen. How many cents does the ruler cost?", "cents", more(["Pen", 45], 38, "Ruler")],
    ],
    check: [
      ["Class A collects 83 cans. Class B collects 57 cans. How many more cans does Class A collect?", "cans", gap(["Class A", 83], ["Class B", 57])],
      ["Noah swims 46 laps in a week. Ella swims 27 more laps than Noah. How many laps does Ella swim?", "laps", more(["Noah", 46], 27, "Ella")],
      ["A blue rope is 120 cm long. A green rope is 75 cm long. How many centimetres shorter is the green rope?", "cm", gap(["Blue", 120], ["Green", 75])],
      ["A bakery makes 165 bread rolls. It makes 48 more muffins than bread rolls. How many muffins does it make?", "muffins", more(["Rolls", 165], 48, "Muffins")],
      ["There were 302 visitors on Sunday and 187 on Monday. How many fewer visitors were there on Monday?", "visitors", gap(["Sunday", 302], ["Monday", 187])],
    ],
  },
  {
    id: "y3-groups", year: 3, title: "Equal groups",
    idea: [
      "When groups are all the same size, draw one bar cut into equal units. Each unit is one group.",
      "If you know one unit, multiply to find the whole bar. If you know the whole bar, divide to find one unit.",
    ],
    example: ["Four bags hold the same number of plums. There are 36 plums altogether. How many plums are in one bag?", "plums", bar("Bags", [[1, "one bag"], [3]], ["all", 36], p(0))],
    guided: [
      ["Five tables seat 8 children each. How many children can sit down?", "children", bar("Tables", [[1, "one table"], [4]], [p(0), 8], "all")],
      ["Three friends share 27 cards equally. How many cards does each friend get?", "cards", bar("Friends", [[1, "one friend"], [2]], ["all", 27], p(0))],
      ["There are 6 rows of 9 carrots. How many carrots are there?", "carrots", bar("Rows", [[1, "one row"], [5]], [p(0), 9], "all")],
      ["A baker puts 40 buns into 5 equal boxes. How many buns are in 2 of the boxes?", "buns", bar("Boxes", [[2, "two boxes"], [3]], ["all", 40], p(0))],
    ],
    check: [
      ["Seven vases hold 4 flowers each. How many flowers are there?", "flowers", bar("Vases", [[1, "one vase"], [6]], [p(0), 4], "all")],
      ["Mr Lim packs 48 pencils equally into 6 cups. How many pencils are in one cup?", "pencils", bar("Cups", [[1, "one cup"], [5]], ["all", 48], p(0))],
      ["Eight children each thread 7 buttons. How many buttons is that altogether?", "buttons", bar("Children", [[1, "one child"], [7]], [p(0), 7], "all")],
      ["A 45 m path is cut into 5 equal sections. How many metres long are 3 sections?", "m", bar("Path", [[3, "three sections"], [2]], ["all", 45], p(0))],
      ["Two packets hold 18 biscuits. Every packet holds the same number. How many biscuits are in 5 packets?", "biscuits", bar("Packets", [[2, "two packets"], [3]], [p(0), 18], "all")],
    ],
  },
  {
    id: "y4-times", year: 4, title: "Times as many",
    idea: [
      "“Three times as many” means one bar is 1 unit and the other is 3 units of the same size.",
      "Find how many units make the amount you know. Divide to get one unit, then multiply to get what the question asks for.",
    ],
    example: ["Kai has 4 times as many marbles as Ren. Together they have 60 marbles. How many marbles does Kai have?", "marbles", bars([["Kai", 4], ["Ren", 1]], ["all", 60], b(0))],
    guided: [
      ["Mum is 3 times as old as Eva. Eva is 12. How old is Mum?", "years", bars([["Mum", 3], ["Eva", 1]], [b(1), 12], b(0))],
      ["A cake needs 5 times as much flour as sugar. Altogether that is 480 g. How many grams of sugar are needed?", "g", bars([["Flour", 5], ["Sugar", 1]], ["all", 480], b(1))],
      ["Sam has twice as many stamps as Jo. Sam has 18 more stamps than Jo. How many stamps does Sam have?", "stamps", bars([["Sam", 2], ["Jo", 1]], [moreThan(0, 1), 18], b(0))],
      ["A cow has 6 times the mass of a calf. The cow's mass is 420 kg. What is the calf's mass in kilograms?", "kg", bars([["Cow", 6], ["Calf", 1]], [b(0), 420], b(1))],
    ],
    check: [
      ["A red kite flies 7 times as high as a blue kite. The blue kite is at 13 m. How many metres high is the red kite?", "m", bars([["Red", 7], ["Blue", 1]], [b(1), 13], b(0))],
      ["Lily picks 3 times as many lemons as Max. Together they pick 92 lemons. How many lemons does Lily pick?", "lemons", bars([["Lily", 3], ["Max", 1]], ["all", 92], b(0))],
      ["A truck carries 5 times as many crates as a van. The truck carries 64 more crates than the van. How many crates does the van carry?", "crates", bars([["Truck", 5], ["Van", 1]], [moreThan(0, 1), 64], b(1))],
      ["A hall holds 8 times as many people as a classroom. The hall holds 216 people. How many people do the hall and the classroom hold altogether?", "people", bars([["Hall", 8], ["Classroom", 1]], [b(0), 216], "all")],
      ["Dan has 4 times as many coins as Bea. Together they have 135 coins. How many more coins does Dan have than Bea?", "coins", bars([["Dan", 4], ["Bea", 1]], ["all", 135], moreThan(0, 1))],
    ],
  },
  {
    id: "y4-total-difference", year: 4, title: "Total and difference",
    idea: [
      "Sometimes you know how much two people have together, and how much more one of them has.",
      "Draw both bars. Take the extra piece off the longer bar and the two bars match. Halve what is left to find the smaller amount.",
    ],
    example: ["Ana and Ben have 50 cards altogether. Ana has 14 more than Ben. How many cards does Ben have?", "cards", both("Ana", "Ben", 50, 14)],
    guided: [
      ["A pencil and a pen are 30 cm long altogether. The pencil is 4 cm longer than the pen. How many centimetres long is the pen?", "cm", both("Pencil", "Pen", 30, 4)],
      ["There are 76 children at camp. There are 10 more girls than boys. How many boys are there?", "boys", both("Girls", "Boys", 76, 10)],
      ["Two buckets hold 19 L altogether. The big one holds 5 L more than the small one. How many litres does the small one hold?", "L", both("Big", "Small", 19, 5)],
      ["A coat and a scarf cost $96 altogether. The coat costs $58 more than the scarf. How many dollars does the scarf cost?", "dollars", both("Coat", "Scarf", 96, 58)],
    ],
    check: [
      ["Two classes have 57 children altogether. Class 4P has 3 more children than Class 4R. How many children are in Class 4R?", "children", both("4P", "4R", 57, 3)],
      ["Mia and Tom save $140 altogether. Mia saves $36 more than Tom. How many dollars does Tom save?", "dollars", both("Mia", "Tom", 140, 36)],
      ["A dog and a cat have a total mass of 33 kg. The dog is 25 kg heavier than the cat. What is the cat's mass in kilograms?", "kg", both("Dog", "Cat", 33, 25)],
      ["Two boxes hold 208 nails altogether. One box holds 46 more nails than the other. How many nails are in the box that holds fewer?", "nails", both("More", "Fewer", 208, 46)],
      ["A train has 315 passengers. There are 79 more adults than children. How many children are on the train?", "children", both("Adults", "Children", 315, 79)],
    ],
  },
  {
    id: "y4-fractions", year: 4, title: "Fractions of an amount",
    idea: [
      "The bottom number of a fraction says how many equal units to cut the bar into. The top number says how many of them to take.",
      "So to find 3/4 of an amount, cut the bar into 4 units, find one unit, then take 3 of them.",
    ],
    example: ["There are 28 apples. 3/4 of them are red. How many apples are red?", "apples", bar("Apples", [[3, "red"], [1]], ["all", 28], p(0))],
    guided: [
      ["A class has 24 children. 1/3 of them walk to school. How many children walk?", "children", bar("Class", [[1, "walk"], [2]], ["all", 24], p(0))],
      ["A rope is 45 m long. 2/5 of it is painted. How many metres are painted?", "m", bar("Rope", [[2, "painted"], [3]], ["all", 45], p(0))],
      ["There are 48 eggs. 5/6 of them are sold. How many eggs are not sold?", "eggs", bar("Eggs", [[5, "sold"], [1, "not sold"]], ["all", 48], p(1))],
      ["1/4 of the seats in a theatre are full. 19 seats are full. How many seats are there altogether?", "seats", bar("Seats", [[1, "full"], [3]], [p(0), 19], "all")],
    ],
    check: [
      ["A book has 63 pages. Nina has read 4/9 of it. How many pages has Nina read?", "pages", bar("Book", [[4, "read"], [5]], ["all", 63], p(0))],
      ["There are 40 boats in a harbour. 3/8 of them are blue. How many boats are not blue?", "boats", bar("Boats", [[3, "blue"], [5, "not blue"]], ["all", 40], p(1))],
      ["A jug holds 750 mL when full. It is 2/3 full. How many millilitres are in it?", "mL", bar("Jug", [[2, "water"], [1]], ["all", 750], p(0))],
      ["2/7 of the sheep on a farm are black. There are 26 black sheep. How many sheep are there altogether?", "sheep", bar("Sheep", [[2, "black"], [5]], [p(0), 26], "all")],
      ["3/5 of the children in a choir are in Year 4. The other 32 children are in Year 3. How many children are in Year 4?", "children", bar("Choir", [[3, "Year 4"], [2, "Year 3"]], [p(1), 32], p(0))],
    ],
  },
  {
    id: "y5-ratio", year: 5, title: "Sharing in a ratio",
    idea: [
      "A ratio of 3 : 2 means 3 units for one and 2 units for the other. All the units are the same size.",
      "Work out how many units match the amount you know, find one unit, then build up the answer.",
    ],
    example: ["Ali and Beth share 45 stickers in the ratio 3 : 2. How many stickers does Ali get?", "stickers", bars([["Ali", 3], ["Beth", 2]], ["all", 45], b(0))],
    guided: [
      ["A drink mixes juice and water in the ratio 1 : 4. There are 60 mL of juice. How many millilitres of water are there?", "mL", bars([["Juice", 1], ["Water", 4]], [b(0), 60], b(1))],
      ["Red and blue tiles are in the ratio 5 : 3. There are 72 tiles altogether. How many tiles are blue?", "tiles", bars([["Red", 5], ["Blue", 3]], ["all", 72], b(1))],
      ["Cats and dogs at a shelter are in the ratio 7 : 4. There are 18 more cats than dogs. How many dogs are there?", "dogs", bars([["Cats", 7], ["Dogs", 4]], [moreThan(0, 1), 18], b(1))],
      ["Sand and gravel are mixed in the ratio 2 : 5. There are 35 kg of gravel. How many kilograms is the whole mix?", "kg", bars([["Sand", 2], ["Gravel", 5]], [b(1), 35], "all")],
    ],
    check: [
      ["Pia and Quinn share $96 in the ratio 5 : 7. How many dollars does Quinn get?", "dollars", bars([["Pia", 5], ["Quinn", 7]], ["all", 96], b(1))],
      ["Adults and children at a pool are in the ratio 2 : 9. There are 54 children. How many adults are there?", "adults", bars([["Adults", 2], ["Children", 9]], [b(1), 54], b(0))],
      ["Two ribbons have lengths in the ratio 8 : 3. The longer one is 65 cm longer than the shorter one. How many centimetres long is the longer ribbon?", "cm", bars([["Longer", 8], ["Shorter", 3]], [moreThan(0, 1), 65], b(0))],
      ["Green and gold paint are mixed in the ratio 4 : 1. Altogether there are 350 mL. How much more green paint than gold paint is there, in millilitres?", "mL", bars([["Green", 4], ["Gold", 1]], ["all", 350], moreThan(0, 1))],
      ["Wins and losses for a team are in the ratio 5 : 2. The team won 15 games and drew none. How many games did it play?", "games", bars([["Wins", 5], ["Losses", 2]], [b(0), 15], "all")],
    ],
  },
  {
    id: "y5-remaining", year: 5, title: "What fraction is left?",
    idea: [
      "When part of a bar is used up, the rest of the bar is what is left. Use the bar to see what fraction that is.",
      "If 3/5 is used, then 2 of the 5 units are left. Match the units that are left with the amount that is left.",
    ],
    example: ["Jin spends 3/5 of some money and has $18 left. How many dollars did Jin start with?", "dollars", bar("Money", [[3, "spent"], [2, "left"]], [p(1), 18], "all")],
    guided: [
      ["A tank is 5/8 full. It takes another 24 L to fill it. How many litres does the full tank hold?", "L", bar("Tank", [[5, "water"], [3, "empty"]], [p(1), 24], "all")],
      ["Rosa has read 2/9 of a book. There are 84 pages left. How many pages has Rosa read?", "pages", bar("Book", [[2, "read"], [7, "left"]], [p(1), 84], p(0))],
      ["A baker sells 5/6 of the loaves and has 11 left. How many loaves were sold?", "loaves", bar("Loaves", [[5, "sold"], [1, "left"]], [p(1), 11], p(0))],
      ["3/10 of a garden is roses, 5/10 is lawn and the rest is herbs. The herbs cover 16 square metres. How many square metres is the garden?", "square metres", bar("Garden", [[3, "roses"], [5, "lawn"], [2, "herbs"]], [p(2), 16], "all")],
    ],
    check: [
      ["A cyclist has ridden 4/7 of a trail. There are 27 km to go. How many kilometres long is the trail?", "km", bar("Trail", [[4, "ridden"], [3, "to go"]], [p(1), 27], "all")],
      ["5/12 of the runners in a race have finished. The other 91 are still running. How many have finished?", "runners", bar("Runners", [[5, "finished"], [7, "running"]], [p(1), 91], p(0))],
      ["Ted gives away 3/8 of some cards and keeps 45. How many cards does Ted give away?", "cards", bar("Cards", [[3, "given"], [5, "kept"]], [p(1), 45], p(0))],
      ["A jar of beads is 1/6 red and 3/6 blue. The other 28 beads are white. How many beads are in the jar?", "beads", bar("Beads", [[1, "red"], [3, "blue"], [2, "white"]], [p(2), 28], "all")],
      ["A school sells 7/10 of its fete tickets on Monday. It has 120 left. How many tickets did it sell on Monday?", "tickets", bar("Tickets", [[7, "sold"], [3, "left"]], [p(1), 120], p(0))],
    ],
  },
  {
    id: "y5-sharing", year: 5, title: "Moving to make it equal",
    idea: [
      "If one person gives some to another, the total does not change. One bar gets shorter and the other gets longer by the same amount.",
      "To make two amounts equal, find the difference and move half of it.",
    ],
    example: ["Uma has 40 beads and Vic has 24. How many beads must Uma give Vic so that they have the same number?", "beads", share(["Uma", 40], ["Vic", 24])],
    guided: [
      ["Jar A has 30 sweets. Jar B has 18. How many sweets must move from A to B so that the jars hold the same number?", "sweets", share(["Jar A", 30], ["Jar B", 18])],
      ["Bus 1 has 47 people and Bus 2 has 31. How many people must change to Bus 2 so that the buses carry the same number?", "people", share(["Bus 1", 47], ["Bus 2", 31])],
      ["A tall tank holds 95 L of water and a short tank holds 61 L. How many litres must be poured from the tall tank into the short tank so that they hold the same amount?", "L", share(["Tall", 95], ["Short", 61])],
      ["Kim has $200 and Lee has $126. How many dollars must Kim give Lee so that they have the same amount?", "dollars", share(["Kim", 200], ["Lee", 126])],
    ],
    check: [
      ["Shelf A has 64 books and Shelf B has 38. How many books must move to Shelf B so that the shelves have the same number?", "books", share(["Shelf A", 64], ["Shelf B", 38])],
      ["Team Red has 85 points to share. Team Blue has 49. How many points must Red give Blue to make the teams equal?", "points", share(["Red", 85], ["Blue", 49])],
      ["A truck carries 150 boxes and a van carries 72. How many boxes must move to the van so that both carry the same number?", "boxes", share(["Truck", 150], ["Van", 72])],
      ["Ava has 312 stamps and Ben has 198. How many stamps must Ava give Ben so that they have the same number?", "stamps", share(["Ava", 312], ["Ben", 198])],
      ["Paddock A has 503 sheep and Paddock B has 271. How many sheep must move to Paddock B so that both have the same number?", "sheep", share(["A", 503], ["B", 271])],
    ],
  },
  {
    id: "y6-percent", year: 6, title: "Percentages with bars",
    idea: [
      "A whole bar is 100%. Cut it into 10 equal units and each unit is 10%. Cut it into 5 and each unit is 20%.",
      "Decide how many units match the amount you know, find one unit, then take as many units as you need.",
    ],
    example: ["A school has 350 students. 30% of them learn an instrument. How many students learn an instrument?", "students", bar("Students", [[3, "instrument"], [7]], ["all", 350], p(0))],
    guided: [
      ["A shirt costs $60. It is reduced by 20%. By how many dollars is it reduced?", "dollars", bar("Price", [[1, "20%"], [4]], ["all", 60], p(0))],
      ["40% of the cars in a car park are white. There are 36 white cars. How many cars are there altogether?", "cars", bar("Cars", [[2, "white"], [3]], [p(0), 36], "all")],
      ["A farmer has 480 pumpkins and sells 70% of them. How many pumpkins are left?", "pumpkins", bar("Pumpkins", [[7, "sold"], [3, "left"]], ["all", 480], p(1))],
      ["After 25% of the water in a tank is used, 135 L are left. How many litres were in the tank at first?", "L", bar("Tank", [[1, "used"], [3, "left"]], [p(1), 135], "all")],
    ],
    check: [
      ["There are 640 seats at a show and 90% are full. How many seats are full?", "seats", bar("Seats", [[9, "full"], [1]], ["all", 640], p(0))],
      ["60% of the members of a club are adults. There are 48 members who are not adults. How many members are there altogether?", "members", bar("Club", [[3, "adults"], [2, "not adults"]], [p(1), 48], "all")],
      ["A bike that cost $450 is reduced by 30%. How many dollars does it cost now?", "dollars", bar("Price", [[3, "off"], [7, "new price"]], ["all", 450], p(1))],
      ["Lena has saved 80% of the price of a game. She needs $17 more. How many dollars has Lena saved?", "dollars", bar("Price", [[4, "saved"], [1, "needed"]], [p(1), 17], p(0))],
      ["75% of the trees in an orchard are apple trees. There are 126 more apple trees than other trees. How many trees are in the orchard?", "trees", bars([["Apple", 3], ["Other", 1]], [moreThan(0, 1), 126], "all")],
    ],
  },
  {
    id: "y6-three-ratio", year: 6, title: "Ratios with three parts",
    idea: [
      "A ratio can have three parts, such as 2 : 3 : 5. Draw one bar for each part, all made from the same unit.",
      "Be careful which units match the number in the question. It might be all of them, one bar, or the gap between two bars.",
    ],
    example: ["Amir, Bo and Cleo share 80 tokens in the ratio 2 : 3 : 5. How many tokens does Bo get?", "tokens", bars([["Amir", 2], ["Bo", 3], ["Cleo", 5]], ["all", 80], b(1))],
    guided: [
      ["A mix has oats, nuts and fruit in the ratio 5 : 2 : 1. There are 120 g of nuts. How many grams is the whole mix?", "g", bars([["Oats", 5], ["Nuts", 2], ["Fruit", 1]], [b(1), 120], "all")],
      ["The sides of a triangle are in the ratio 3 : 4 : 6. Its perimeter is 91 cm. How many centimetres long is the longest side?", "cm", bars([["Side A", 3], ["Side B", 4], ["Side C", 6]], ["all", 91], b(2))],
      ["Red, blue and green pegs are in the ratio 7 : 4 : 2. There are 45 more red pegs than blue pegs. How many green pegs are there?", "pegs", bars([["Red", 7], ["Blue", 4], ["Green", 2]], [moreThan(0, 1), 45], b(2))],
      ["Three friends are paid in the ratio 2 : 3 : 4. The smallest share is $58. How many dollars is the largest share?", "dollars", bars([["First", 2], ["Second", 3], ["Third", 4]], [b(0), 58], b(2))],
    ],
    check: [
      ["Three pipes have lengths in the ratio 1 : 4 : 7. Their total length is 180 cm. How many centimetres long is the longest pipe?", "cm", bars([["Short", 1], ["Middle", 4], ["Long", 7]], ["all", 180], b(2))],
      ["A fruit box has apples, pears and figs in the ratio 6 : 5 : 2. There are 65 pears. How many apples are there?", "apples", bars([["Apples", 6], ["Pears", 5], ["Figs", 2]], [b(1), 65], b(0))],
      ["Gold, silver and bronze stars are in the ratio 2 : 3 : 8. There are 70 more bronze stars than silver stars. How many stars are there altogether?", "stars", bars([["Gold", 2], ["Silver", 3], ["Bronze", 8]], [moreThan(2, 1), 70], "all")],
      ["The angles of a triangle are in the ratio 2 : 3 : 4. The angles add to 180 degrees. How many degrees is the largest angle?", "degrees", bars([["Angle A", 2], ["Angle B", 3], ["Angle C", 4]], ["all", 180], b(2))],
      ["Concrete uses cement, sand and stone in the ratio 1 : 2 : 4. A builder uses 96 kg of stone. How many kilograms of sand does the builder use?", "kg", bars([["Cement", 1], ["Sand", 2], ["Stone", 4]], [b(2), 96], b(1))],
    ],
  },
  {
    id: "y6-remainder", year: 6, title: "Fraction of what is left",
    idea: [
      "Some problems take a fraction, and then a fraction of what is left. The second fraction is not a fraction of the whole bar.",
      "Draw the bar, cut off the first part, then cut up only the rest. Choose units so that every piece is made from whole units of the same size.",
    ],
    example: ["Mei spends 1/3 of some money on a book, then 1/2 of what is left on lunch. Mei has $14 left. How many dollars did Mei start with?", "dollars", bar("Money", [[1, "book"], [1, "lunch"], [1, "left"]], [p(2), 14], "all")],
    guided: [
      ["Raj eats 1/4 of a box of dates, then 1/3 of what is left. There are 16 dates left. How many dates were in the box?", "dates", bar("Dates", [[1, "first"], [1, "second"], [2, "left"]], [p(2), 16], "all")],
      ["A baker sells 1/5 of some rolls in the morning and 3/4 of the rest in the afternoon. 13 rolls are left. How many rolls were there at first?", "rolls", bar("Rolls", [[1, "morning"], [3, "afternoon"], [1, "left"]], [p(2), 13], "all")],
      ["2/5 of the beads in a tin are red. 2/3 of the rest are blue. The other 22 beads are clear. How many beads are red?", "beads", bar("Beads", [[2, "red"], [2, "blue"], [1, "clear"]], [p(2), 22], p(0))],
      ["A hiker walks 1/2 of a track on Day 1 and 2/5 of the rest on Day 2. There are 21 km left. How many kilometres long is the track?", "km", bar("Track", [[5, "Day 1"], [2, "Day 2"], [3, "left"]], [p(2), 21], "all")],
    ],
    check: [
      ["Tess spends 1/4 of some savings on paint and 2/3 of the rest on brushes. Tess has $19 left. How many dollars did Tess have at first?", "dollars", bar("Savings", [[1, "paint"], [2, "brushes"], [1, "left"]], [p(2), 19], "all")],
      ["3/7 of the fish in a pond are gold. 1/4 of the rest are black. The other 36 fish are white. How many fish are in the pond?", "fish", bar("Fish", [[3, "gold"], [1, "black"], [3, "white"]], [p(2), 36], "all")],
      ["Dev uses 1/3 of a rope to tie a tent and 3/8 of the rest to tie a tarp. 15 m are left. How many metres long was the rope?", "m", bar("Rope", [[4, "tent"], [3, "tarp"], [5, "left"]], [p(2), 15], "all")],
      ["A library lends 2/5 of its new books in week 1 and 5/6 of the rest in week 2. 17 new books have not been lent. How many were lent in week 2?", "books", bar("Books", [[4, "week 1"], [5, "week 2"], [1, "not lent"]], [p(2), 17], p(1))],
      ["1/6 of the people at a park are walking dogs. 2/5 of the rest are running. The other 54 people are sitting. How many people are running?", "people", bar("People", [[1, "dogs"], [2, "running"], [3, "sitting"]], [p(2), 54], p(1))],
    ],
  },
];
