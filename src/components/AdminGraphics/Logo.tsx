import React from 'react'

/** White card keeps the logo legible on the dark admin theme. Login and create-first-user screen logo in the Payload admin. */
export const AdminLogo: React.FC = () => (
  /* eslint-disable-next-line @next/next/no-img-element */
  <img
    src="/logo.png"
    alt="Madrasa Sargamela"
    width={200}
    height={195}
    style={{
      display: 'block',
      width: 200,
      height: 'auto',
      margin: '0 auto',
      padding: 16,
      background: '#fff',
      borderRadius: 16,
      boxSizing: 'content-box',
    }}
  />
)

export default AdminLogo
