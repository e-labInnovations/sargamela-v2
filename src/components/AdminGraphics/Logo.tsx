import React from 'react'

/** White card keeps the logo legible on the dark admin theme. Login and create-first-user screen logo in the Payload admin. */
export const AdminLogo: React.FC = () => (
  /* eslint-disable-next-line @next/next/no-img-element */
  <img
    src="/logo.png"
    alt="Madrasa Sargamela"
    width={120}
    height={117}
    style={{
      display: 'block',
      width: 120,
      height: 'auto',
      margin: '0 auto',
      padding: 12,
      background: '#fff',
      borderRadius: 14,
      boxSizing: 'content-box',
    }}
  />
)

export default AdminLogo
