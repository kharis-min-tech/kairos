import type { Metadata } from 'next';
import { AcceptableUseBody } from '@/components/legal/acceptable-use-body';

export const metadata: Metadata = {
  title: 'Acceptable Use Policy | Kharis Ministries',
  description:
    'How members are expected to use iKharis, the internal Kharis Ministries platform.',
};

export default function AcceptableUsePage() {
  return <AcceptableUseBody />;
}
