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

  it('keeps horizontal signature baselines aligned when only one column is signed across ReportSignatureGrid and AccomplishmentFormSheet', () => {
    const sigUrl = 'data:image/png;base64,ONE_SIGNED';

    // ReportSignatureGrid (calm & underline): unsigned column matches signed column underline-box minHeight
    for (const variant of ['calm', 'underline'] as const) {
      const { unmount } = render(
        <ReportSignatureGrid
          variant={variant}
          lineHeight={38}
          fontSize={11.5}
          entries={[
            { printedName: 'Exo John Rogador', roleTitle: 'Prepared By', subtitle: 'Assigned Operator' },
            {
              signatureUrl: sigUrl,
              signatureAlt: 'Verifier sig',
              printedName: 'Kevin Vilbar',
              roleTitle: 'Checked / Verified By',
              subtitle: 'Plant Operations Head · Verified Dec 6, 2026',
            },
          ]}
        />,
      );

      const unsignedLineBox = screen.getByText('Exo John Rogador').parentElement as HTMLElement;
      const signedLineBox = screen.getByText('Kevin Vilbar').parentElement as HTMLElement;
      expect(unsignedLineBox.style.minHeight).toBe(signedLineBox.style.minHeight);
      expect(signedLineBox.style.minHeight).not.toBe('38px');
      unmount();
    }

    // ReportSignatureGrid (boxed): unsigned column matches signed column height
    const { unmount: unmountBoxed } = render(
      <ReportSignatureGrid
        variant="boxed"
        entries={[
          { printedName: 'Unsigned Op', roleTitle: 'Prepared By' },
          { signatureUrl: sigUrl, signatureAlt: 'Boxed sig', printedName: 'Kevin Vilbar', roleTitle: 'Checked By' },
        ]}
      />,
    );
    const boxedCells = screen.getAllByRole('cell');
    const boxedLineBoxes = boxedCells.map((cell) => cell.firstElementChild as HTMLElement);
    expect(boxedLineBoxes[0].style.height).toBe('42px');
    expect(boxedLineBoxes[1].style.height).toBe('42px');
    unmountBoxed();

    // AccomplishmentFormSheet: when only Checked by is signed, Prepared by keeps equal slot height, width, and top-aligned row
    render(
      <AccomplishmentFormSheet
        reportDate="2026-12-06"
        entries={[]}
        preparedByName="Exo John Rogador"
        preparedByTitle="Operator"
        preparedSignatureUrl={null}
        checkedByName="Kevin Vilbar"
        checkedByTitle="Plant Operations Head"
        checkedSignatureUrl={sigUrl}
        checkedAt="2026-12-06T07:40:00Z"
        status="checked"
      />,
    );

    const prepBlock = screen.getByText('Prepared by:').parentElement as HTMLElement;
    const checkBlock = screen.getByText('Checked by:').parentElement as HTMLElement;
    const signOffRow = prepBlock.parentElement as HTMLElement;
    expect(signOffRow.style.alignItems).toBe('flex-start');
    expect(prepBlock.style.width).toBe('265px');
    expect(checkBlock.style.width).toBe('265px');
    expect((prepBlock.children[1] as HTMLElement).style.height).toBe('30px');
    expect((checkBlock.children[1] as HTMLElement).style.height).toBe('30px');
  });
});
