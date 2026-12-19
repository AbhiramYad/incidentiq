import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// Validated with the dataviz palette checker (CVD + lightness). Amber is below 3:1
// on white, so the chart always ships with a legend and a table view.
export const SEVERITY_COLORS = { critical: '#c9302c', warning: '#e09400', info: '#5b8def' };
const ORDER = ['info', 'warning', 'critical']; // bottom → top of each stack

/** The highest non-zero segment of a day's stack gets the rounded data-end. */
const topSeverity = (row) => [...ORDER].reverse().find((sev) => row[sev] > 0);

const shortDay = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="card" style={{ padding: '8px 10px', fontSize: 12.5 }}>
      <strong>{shortDay(label)}</strong>
      {[...ORDER].reverse().map((sev) => (
        <div key={sev} className="row" style={{ gap: 6 }}>
          <i style={{ width: 9, height: 9, borderRadius: 2, background: SEVERITY_COLORS[sev], display: 'inline-block' }} />
          <span style={{ textTransform: 'capitalize' }}>{sev}</span>
          <span style={{ marginLeft: 'auto', fontWeight: 600 }}>{row[sev]}</span>
        </div>
      ))}
      <div className="muted" style={{ borderTop: '1px solid var(--border)', marginTop: 4, paddingTop: 4 }}>
        Total {row.total}
      </div>
    </div>
  );
}

export default function IncidentsPerDayChart({ data }) {
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.total));

  return (
    <section className="card" aria-labelledby="perday-title">
      <div className="card-header">
        <h2 id="perday-title">Incidents per day</h2>
        <div className="chart-legend" style={{ marginLeft: 'auto' }} aria-label="Legend">
          {[...ORDER].reverse().map((sev) => (
            <span key={sev} style={{ textTransform: 'capitalize' }}>
              <i style={{ background: SEVERITY_COLORS[sev] }} />
              {sev}
            </span>
          ))}
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
          {showTable ? 'Chart' : 'Table'}
        </button>
      </div>
      <div className="card-body">
        {showTable ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Critical</th>
                  <th>Warning</th>
                  <th>Info</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.map((d) => (
                  <tr key={d.day}>
                    <td>{shortDay(d.day)}</td>
                    <td>{d.critical}</td>
                    <td>{d.warning}</td>
                    <td>{d.info}</td>
                    <td>
                      <strong>{d.total}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ width: '100%', height: 240 }} role="img" aria-label="Stacked column chart of incidents per day by severity">
            <ResponsiveContainer>
              <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="#e7e7e7" />
                <XAxis dataKey="day" tickFormatter={shortDay} tickLine={false} axisLine={{ stroke: '#c2c2c2' }} tick={{ fill: '#5d6778', fontSize: 12 }} />
                <YAxis allowDecimals={false} domain={[0, max]} tickLine={false} axisLine={false} tick={{ fill: '#5d6778', fontSize: 12 }} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(31,42,68,0.05)' }} />
                {ORDER.map((sev) => (
                  <Bar
                    key={sev}
                    dataKey={sev}
                    stackId="s"
                    fill={SEVERITY_COLORS[sev]}
                    // 2px surface-coloured gap between stacked segments
                    stroke="#ffffff"
                    strokeWidth={2}
                    isAnimationActive={false}
                  >
                    {data.map((row) => (
                      <Cell key={row.day} radius={topSeverity(row) === sev ? [4, 4, 0, 0] : 0} />
                    ))}
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}
