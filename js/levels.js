// Built-in levels: three short lessons, then puzzles made by tools/generate.js with the original rules.
// #  wall   .  empty   I  ice   [ ] =  ice bonded right / left / both   S  stone   J  jar   B  burning jar
// F  fire   D/d  wizard facing right/left. Run `node tools/check-levels.js` after editing.
(function (root) {
  const LEVELS = [
    {
      name: "First Kick",
      hint: "Walk into ice to kick it. Kicked ice slides until it hits something.",
      map: [
        "##########",
        "#........#",
        "#.D.I..F.#",
        "##########",
      ],
    },
    {
      name: "Cut Loose",
      hint: "Magic makes ice diagonally below you, frozen to what you stand on. Melt the frozen link and the rest drops.",
      map: [
        "###########",
        "#.........#",
        "#.D.......#",
        "####......#",
        "####......#",
        "####..F...#",
        "###########",
      ],
    },
    {
      name: "Heavy Stone",
      hint: "Stones move one tile per kick, but they slide freely on ice, and fire can't melt them.",
      map: [
        "############",
        "#..........#",
        "#.D.S......#",
        "####[==]...#",
        "####....F..#",
        "############",
      ],
    },
    {
      name: "Hearth Gap",
      map: [
        "#######",
        "##...d#",
        "##...##",
        "##.####",
        "#..####",
        "##F..F#",
        "#######",
      ],
    },
    {
      name: "Two Rooms",
      map: [
        "##############",
        "###..##.....D#",
        "#FII....####.#",
        "######..F#####",
        "##############",
      ],
    },
    {
      name: "Jar Nook",
      map: [
        "##########",
        "####.....#",
        "###....#D#",
        "#F..FF##J#",
        "##########",
      ],
    },
    {
      name: "Ember Steps",
      map: [
        "##########",
        "##.......#",
        "#......DI#",
        "#.F..#####",
        "#FF.F#####",
        "##########",
      ],
    },
    {
      name: "The Chute",
      map: [
        "########",
        "##.....#",
        "#....D##",
        "#...FI##",
        "#F..####",
        "###.####",
        "##..####",
        "##..F###",
        "########",
      ],
    },
    {
      name: "Stone Ledge",
      map: [
        "#########",
        "##......#",
        "#.....d##",
        "#F.F..S##",
        "#F.######",
        "#########",
      ],
    },
    {
      name: "Twin Pockets",
      map: [
        "############",
        "######D#####",
        "###....#####",
        "#F....##F###",
        "#I..F...I..#",
        "############",
      ],
    },
    {
      name: "Long Way Down",
      map: [
        "###########",
        "########..#",
        "###..F..d[#",
        "##...######",
        "##..#######",
        "##.....####",
        "#FF..#..F##",
        "###########",
      ],
    },
    {
      name: "Boulder Run",
      map: [
        "##############",
        "#...d.######F#",
        "#F..S..F....F#",
        "##############",
      ],
    },
    {
      name: "Frozen Stair",
      map: [
        "###########",
        "#########F#",
        "###d....FI#",
        "######..==#",
        "#####.....#",
        "#.....F...#",
        "#F######..#",
        "###########",
      ],
    },
    {
      name: "Deep Well",
      map: [
        "########",
        "##d....#",
        "###....#",
        "###...F#",
        "###...I#",
        "###...##",
        "###...##",
        "#F..F###",
        "########",
      ],
    },
    {
      name: "Stone and Bond",
      map: [
        "##########",
        "##....d###",
        "#.....####",
        "#....F.SF#",
        "#F...I.###",
        "#=.#######",
        "#####I#I##",
        "##########",
      ],
    },
    {
      name: "Ember Gallery",
      map: [
        "############",
        "#D........##",
        "########...#",
        "######....##",
        "#####.....##",
        "##...F..F.F#",
        "##..########",
        "##F#########",
        "############",
      ],
    },
    {
      name: "Kiln",
      map: [
        "##############",
        "#FI...########",
        "#####.....F..#",
        "#####F....F.J#",
        "#######d..S.##",
        "##############",
      ],
    },
    {
      name: "The Long Bridge",
      map: [
        "#############",
        "#d........###",
        "########...##",
        "#########..##",
        "######F.F..##",
        "#########..##",
        "#########..F#",
        "#########..F#",
        "#############",
      ],
    },
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = LEVELS;
  else root.LEVELS = LEVELS;
})(this);
