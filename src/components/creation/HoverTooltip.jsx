// HoverTooltip — map overlay extracted verbatim from Creation.jsx.
export default function HoverTooltip({
  hoveredInfo,
}) {
  return (
          <div
            style={{
              position: 'absolute',
              left: hoveredInfo.x + 14,
              top: hoveredInfo.y + 14,
              pointerEvents: 'none',
              backgroundColor: 'white',
              padding: '10px 14px',
              borderRadius: 0,
              boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
              fontSize: '12px',
              zIndex: 1000,
              minWidth: '160px',
              maxWidth: '260px',
              borderLeft: `3px solid ${hoveredInfo.accentColor || 'rgb(var(--c-gray-500))'}`,
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 2, color: 'rgb(var(--c-gray-800))' }}>{hoveredInfo.name}</div>
            {hoveredInfo.layerType && (
              <div style={{ color: 'rgb(var(--c-gray-400))', fontSize: '10px', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {hoveredInfo.layerType}
              </div>
            )}
            {hoveredInfo.details && hoveredInfo.details.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                {hoveredInfo.details.map((d, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                    <span style={{ color: 'rgb(var(--c-gray-500))' }}>{d.label}</span>
                    <span style={{ fontWeight: 500, color: 'rgb(var(--c-gray-700))', textAlign: 'right' }}>{d.value}</span>
                  </div>
                ))}
              </div>
            )}
            {!hoveredInfo.details && hoveredInfo.techs && (
              <div style={{ color: 'rgb(var(--c-gray-600))' }}>{hoveredInfo.techs}</div>
            )}
          </div>
  );
}
