/** The same numbers as the chart above it, for anyone who would rather read them. */
export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-9 cursor-pointer items-center text-[0.9375rem] text-mint-deep underline underline-offset-4">Show as a table</summary>
      <div className="mt-2 max-w-full overflow-x-auto" role="region" aria-label="The same as a table" tabIndex={0}>
        <table className="w-full text-left text-[0.9375rem]">
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell} scope="col" className="border-b border-paper-line py-2 pr-4 font-medium">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([first, ...rest], index) => (
              <tr key={index}>
                <th scope="row" className="border-b border-paper-line py-2 pr-4 font-normal">
                  {first}
                </th>
                {rest.map((cell, at) => (
                  <td key={at} className="border-b border-paper-line py-2 pr-4 tabular-nums">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
