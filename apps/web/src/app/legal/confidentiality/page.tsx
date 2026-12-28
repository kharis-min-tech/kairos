import type { Metadata } from 'next';
import { ConfidentialityBody } from '@/components/legal/confidentiality-body';

export const metadata: Metadata = {
  title: 'Confidentiality & Data Handling Undertaking | Kharis Ministries',
  description:
    'Written undertaking required from anyone granted a leadership or administrative role in iKharis.',
};

export default function ConfidentialityPage() {
  return <ConfidentialityBody />;
}
