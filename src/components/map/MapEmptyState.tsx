import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/** What a map route shows when there is no map to show. */
export function MapEmptyState({ title, description }: { title: string; description: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        <Link href="/maps" className="text-primary hover:underline">
          Back to maps
        </Link>
      </CardContent>
    </Card>
  );
}

/** One answer for a missing, deleted or forbidden map, so it does not reveal which. */
export function MapNotFound() {
  return (
    <MapEmptyState
      title="Map not found"
      description="This map doesn't exist or has been deleted."
    />
  );
}
