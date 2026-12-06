import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import { ReportSignatureGrid } from '@/components/ReportSheetPrimitives';

describe('Report signature rendering', () => {
  it('renders signature images above printed names on AccomplishmentFormSheet when attached and falls back cleanly when null', () => {
    const prepSig = 'data:image/png;base64,AAAABBBB';
    const checkSig = 'data:image/webp;base64,CCCCDDDD';

    const { rerender } = render(
      <AccomplishmentFormSheet
        reportDate="2026-12-06"
        entries={[]}
        preparedByName="Juan Dela Cruz"
        preparedByTitle="Water Plant Operator"
        preparedSignatureUrl={prepSig}
        checkedByName="Kevin Vilbar"
        checkedByTitle="Operations Head"
        checkedSignatureUrl={checkSig}
        status="checked"
      />,
    );

    const prepImg = screen.getByAltText('Juan Dela Cruz signature');
    const checkImg = screen.getByAltText('Kevin Vilbar signature');
    expect(prepImg).toHaveAttribute('src', prepSig);
    expect(checkImg).toHaveAttribute('src', checkSig);
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
    expect(screen.getByText('Kevin Vilbar')).toBeInTheDocument();

    rerender(
      <AccomplishmentFormSheet
        reportDate="2026-12-06"
        entries={[]}
        preparedByName="Juan Dela Cruz"
        preparedByTitle="Water Plant Operator"
        preparedSignatureUrl={null}
        checkedByName="Kevin Vilbar"
        checkedByTitle="Operations Head"
        checkedSignatureUrl={null}
        status="checked"
      />,
    );

    expect(screen.queryByAltText('Juan Dela Cruz signature')).not.toBeInTheDocument();
    expect(screen.queryByAltText('Kevin Vilbar signature')).not.toBeInTheDocument();
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
    expect(screen.getByText('Kevin Vilbar')).toBeInTheDocument();
  });

  it('renders signature images across boxed, calm, and underline ReportSignatureGrid variants', () => {
    const sigUrl = 'data:image/png;base64,SIGTEST';
    for (const variant of ['boxed', 'calm', 'underline'] as const) {
      const { unmount } = render(
        <ReportSignatureGrid
          variant={variant}
          entries={[
            {
              signatureUrl: sigUrl,
              signatureAlt: `Sig-${variant}`,
              printedName: `Signer-${variant}`,
              roleTitle: 'Prepared By',
            },
            {
              signatureUrl: null,
              printedName: `Unsigned-${variant}`,
              roleTitle: 'Checked By',
            },
          ]}
        />,
      );

      expect(screen.getByAltText(`Sig-${variant}`)).toHaveAttribute('src', sigUrl);
      expect(screen.getByText(`Signer-${variant}`)).toBeInTheDocument();
      expect(screen.getByText(`Unsigned-${variant}`)).toBeInTheDocument();
      unmount();
    }
  });
});
