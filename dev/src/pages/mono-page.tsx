import { PageIntro, PageStack, Section } from '../lab/index.ts';

const MONO_FONT = "'Kognabo Mono Preview', ui-monospace, monospace";

const TABULAR_ROWS = [
  { label: 'Revenue', q1: '12,450.00', q2: '9,832.75', q3: '14,201.50', q4: '11,087.30' },
  { label: 'Expenses', q1: '8,100.00', q2: '7,940.25', q3: '10,320.00', q4: '9,455.80' },
  { label: 'Margin', q1: '4,350.00', q2: '1,892.50', q3: '3,881.50', q4: '1,631.50' },
] as const;

const AMBIGUOUS_SET = 'Il1 O0 rn m';

const CODE_SIZES = [12, 14, 16] as const;

const CODE_SAMPLE = `function rollDice(sides: number): number {
  const roll = Math.floor(Math.random() * sides) + 1;
  return roll; // 1..sides
}

const HP = rollDice(20) + 10;
const isCrit = HP === 30;
console.log(\`HP: \${HP} critical: \${isCrit}\`);`;

export function MonoPage() {
  return (
    <PageStack>
      <PageIntro
        title="Mono Companion"
        summary="Tabular data, ambiguous-glyph checks, and code samples using Kognabo Mono."
        utility="Validates the monospaced companion for alignment, disambiguation, and code readability."
        functions={['tabular figures', 'ambiguous glyphs', 'code sample']}
      />
      <Section title="Tabular / numeric sample">
        <div className="mono-table-wrap">
          <table className="mono-table" style={{ fontFamily: MONO_FONT }}>
            <thead>
              <tr>
                <th>Category</th>
                <th>Q1</th>
                <th>Q2</th>
                <th>Q3</th>
                <th>Q4</th>
              </tr>
            </thead>
            <tbody>
              {TABULAR_ROWS.map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td>{row.q1}</td>
                  <td>{row.q2}</td>
                  <td>{row.q3}</td>
                  <td>{row.q4}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Ambiguous character set">
        <div className="mono-ambiguous-grid">
          {([18, 24, 32, 48] as const).map((size) => (
            <div key={size} className="mono-ambiguous-chip">
              <span className="mono-ambiguous-label">{size}px</span>
              <span
                className="mono-ambiguous-sample"
                style={{ fontFamily: MONO_FONT, fontSize: `${size}px` }}
              >
                {AMBIGUOUS_SET}
              </span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Code sample">
        <div className="mono-code-grid">
          {CODE_SIZES.map((size) => (
            <div key={size} className="mono-code-chip">
              <span className="mono-code-label">{size}px</span>
              <pre
                className="mono-code-block"
                style={{ fontFamily: MONO_FONT, fontSize: `${size}px` }}
              >
                {CODE_SAMPLE}
              </pre>
            </div>
          ))}
        </div>
      </Section>
    </PageStack>
  );
}
