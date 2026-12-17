// Anonymous examples from the validated games in tests/workbook.test.cjs.
// Keep the position, solution, and coaching text derived from the same moves
// as the downloadable workbook. No archive, real player names, or IDs.
function sampleGames() {
  const examples = [
    ["First", "Second", "1. K10 M10 2. G13 O10 3. K12 O12 4. M12 O11 5. O9 N10 6. P10 M9 7. P12 M8 8. M7 N8 9. L12 J12 10. K11 K13 11. L11 J13 12. L11 N13 13. J10 H9 14. P11 P13 15. M14 N13 16. L13 L14 17. H13 Q11 18. O12 N12 19. N11 P10 20. N14 Q10"],
    ["First", "First", "K10 A1 L10 A3 M10 A5 N10 A7 B1 A9 O10"],
    ["Second", "First", "K10 A1 L10 A3 M10 A5 N10 A7 O10"],
  ];
  return examples.map(([seat, winner, moves], i) => {
    const first = seat === 'First' ? 'You' : 'Opponent';
    const second = seat === 'Second' ? 'You' : 'Opponent';
    const record = `[Lapilli "1"]\n[First "${first}"]\n[Second "${second}"]\n[Winner "${winner}"]\n\n${moves}`;
    return { name: `Sample game ${i + 1}`, text: async () => record };
  });
}

if (typeof module !== 'undefined' && module.exports) module.exports = sampleGames;
if (typeof window !== 'undefined') window.lapilliSampleGames = sampleGames;
