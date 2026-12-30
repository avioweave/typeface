import { useState } from 'react';
import { PageIntro, PageStack, Section } from '../lab/index.ts';

const DEFAULT_TEXT = 'Hamburgefonstiv agon 0123 Il1 O0';

export function ComparePage() {
  const [size, setSize] = useState(28);
  const [text, setText] = useState(DEFAULT_TEXT);

  return (
    <PageStack>
      <PageIntro
        title="Compare Directions"
        summary="Every built face at the same text and adjustable size for side-by-side comparison."
        utility="Identifies which faces hold up at small sizes and which collapse."
        functions={['face comparison', 'size slider']}
      />
      <Section title="Face comparison">
        <div className="compare-controls">
          <label>
            Size{' '}
            <input
              type="range"
              min={8}
              max={96}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
          </label>
          <output>{size}px</output>
          <label className="compare-text">
            Text{' '}
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
        </div>
        <p style={{ opacity: 0.6 }}>
          Drag the size down to 12–14px — that is where the differences that
          matter show up.
        </p>
        <p style={{ opacity: 0.6 }}>
          Font faces will appear here once <code>npm run build</code> populates
          the showcase with web fonts.
        </p>
        <div className="compare-grid">
          <div className="compare-row">
            <span className="compare-label">
              Regular<em>Family</em>
            </span>
            <span className="compare-sample font-preview" style={{ fontSize: size }}>
              {text}
            </span>
          </div>
        </div>
      </Section>
    </PageStack>
  );
}
