import { PageTitle } from "../layout/PageTitle";
import { useT } from "../i18n/I18nProvider";

/** A page that is built in a later step. */
export default function Placeholder({ title, step }: { title: string; step: number }) {
  const t = useT();
  return (
    <div>
      <PageTitle>{title}</PageTitle>
      <p className="mt-4 text-secondary">{t.placeholder.comingInStep(step)}</p>
    </div>
  );
}
