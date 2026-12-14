import React from 'react'

/** Small square mark in the Payload admin nav and header; fills the slot Payload gives it. */
export const AdminIcon: React.FC = () => (
  /* eslint-disable-next-line @next/next/no-img-element */
  <img
    src="/icon.png"
    alt="Madrasa Sargamela"
    width={28}
    height={28}
    style={{
      display: 'block',
      width: '100%',
      height: '100%',
      aspectRatio: '1 / 1',
      objectFit: 'contain',
      padding: 2,
      background: '#fff',
      borderRadius: 6,
      boxSizing: 'border-box',
    }}
  />
)

export default AdminIcon
