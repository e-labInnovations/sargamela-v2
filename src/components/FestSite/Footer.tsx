'use client'

import React from 'react'
import { Mail, Phone, Globe, createLucideIcon } from 'lucide-react'
import { EventSetting } from '@/payload-types'

// lucide-react 1.x dropped brand icons; these are the 0.378 icon nodes (ISC licence).
const Facebook = createLucideIcon('Facebook', [
  ['path', { d: 'M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z', key: '1jg4f8' }],
])
const Instagram = createLucideIcon('Instagram', [
  ['rect', { width: '20', height: '20', x: '2', y: '2', rx: '5', ry: '5', key: '2e1cvw' }],
  ['path', { d: 'M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z', key: '9exkf1' }],
  ['line', { x1: '17.5', x2: '17.51', y1: '6.5', y2: '6.5', key: 'r4j83e' }],
])
const Youtube = createLucideIcon('Youtube', [
  [
    'path',
    {
      d: 'M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17',
      key: '1q2vi4',
    },
  ],
  ['path', { d: 'm10 15 5-3-5-3z', key: '1jp15x' }],
])

interface FooterProps {
  organizerName?: string
  contactEmail?: string
  contactPhone?: string
  socialLinks?: EventSetting['socialLinks']
}

export const Footer: React.FC<FooterProps> = ({
  organizerName,
  contactEmail,
  contactPhone,
  socialLinks,
}) => {
  const getSocialIcon = (platform: string) => {
    switch (platform) {
      case 'facebook':
        return <Facebook className="w-5 h-5" />
      case 'instagram':
        return <Instagram className="w-5 h-5" />
      case 'youtube':
        return <Youtube className="w-5 h-5" />
      case 'website':
        return <Globe className="w-5 h-5" />
      default:
        return <Globe className="w-5 h-5" />
    }
  }

  const getSocialLabel = (platform: string) => {
    return platform.charAt(0).toUpperCase() + platform.slice(1)
  }

  return (
    <footer className="bg-linear-to-b/srgb from-primary-darker to-dark-surface text-on-dark py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Organizer Name */}
        {organizerName && (
          <div className="text-center">
            <h3 className="text-2xl font-malayalam font-bold text-accent-on-dark mb-2">
              {organizerName}
            </h3>
          </div>
        )}

        {/* Contact Information */}
        {(contactEmail || contactPhone) && (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 text-sm">
            {contactEmail && (
              <a
                href={`mailto:${contactEmail}`}
                className="flex items-center gap-2 hover:text-accent-on-dark transition-colors"
              >
                <Mail className="w-4 h-4" />
                <span>{contactEmail}</span>
              </a>
            )}
            {contactPhone && (
              <a
                href={`tel:${contactPhone}`}
                className="flex items-center gap-2 hover:text-accent-on-dark transition-colors"
              >
                <Phone className="w-4 h-4" />
                <span>{contactPhone}</span>
              </a>
            )}
          </div>
        )}

        {/* Social Links */}
        {socialLinks && socialLinks.length > 0 && (
          <div className="flex items-center justify-center gap-4">
            {socialLinks.map((link, index) => (
              <a
                key={index}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-accent hover:text-accent-foreground rounded-lg transition-colors"
                aria-label={getSocialLabel(link.platform)}
              >
                {getSocialIcon(link.platform)}
                <span className="text-sm font-semibold">{getSocialLabel(link.platform)}</span>
              </a>
            ))}
          </div>
        )}

        {/* Copyright */}
        <div className="text-center text-xs text-on-dark/60 border-t border-on-dark/20 pt-4">
          <p>
            © {new Date().getFullYear()} {organizerName || 'Sargamela'}. All rights reserved.
          </p>
          <p className="mt-1">
            Powered by{' '}
            <a
              href="https://elabins.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent-on-dark hover:underline"
            >
              elabins.com
            </a>
          </p>
        </div>
      </div>
    </footer>
  )
}
