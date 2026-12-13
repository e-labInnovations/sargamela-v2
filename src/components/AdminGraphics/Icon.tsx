import React from 'react'

/** Small mark shown in the Payload admin nav and header. */
export const AdminIcon: React.FC = () => (
  /* eslint-disable-next-line @next/next/no-img-element */
  <img
    src="/icon.png"
    alt="Madrasa Sargamela"
    width={32}
    height={32}
    style={{
      display: 'block',
      width: 32,
      height: 32,
      objectFit: 'contain',
      padding: 3,
      background: '#fff',
      borderRadius: 8,
      boxSizing: 'border-box',
    }}
  />
)

export default AdminIcon
