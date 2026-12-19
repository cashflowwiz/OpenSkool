// Le pixel d'ouverture : une image transparente d'un point, la même que la signature soit bonne ou non.
import { verifierPixel } from '@/lib/studio/messages/liens';
import { noterOuverture } from '@/lib/studio/messages/suivi';

const GIF = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));
const image = () => new Response(GIF, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, private', 'X-Robots-Tag': 'noindex' } });

export async function GET(_: Request, { params }: { params: Promise<{ message: string; signature: string }> }) {
  const { message, signature } = await params;
  if (verifierPixel(message, signature)) await noterOuverture(message).catch((e) => console.error('[ouverture]', e));
  return image();
}
export const HEAD = async () => image();
