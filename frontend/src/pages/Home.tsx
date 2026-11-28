import { Link } from "react-router";
import { useLectures } from "../api/LecturesProvider";
import { LectureCard } from "../components/LectureCard";
import { MascotSays } from "../components/Mascot";
import { mascotFor } from "../components/mascotVariant";
import { NewLectureButton } from "../components/Upload";
import { useT } from "../i18n/I18nProvider";
import { PageTitle } from "../layout/PageTitle";
import { useProfile } from "../lib/profile";

/** Home: greeting (with the language toggle on the same row), the mascot's hint, the latest lectures. */
export default function Home() {
  const t = useT();
  const { profile } = useProfile();
  const { lectures } = useLectures();
  const latest = lectures?.slice(0, 4) ?? [];
  const firstTime = lectures !== null && lectures.length === 0;

  return (
    <div className="space-y-8">
      <PageTitle title={t.home.title}>{profile.name ? t.home.greeting(profile.name) : t.home.greetingNoName}</PageTitle>

      <MascotSays variant={mascotFor(profile.interests)}>
        <p>{firstTime ? t.home.mascotHello : t.home.mascotBack}</p>
      </MascotSays>

      {/* On narrow screens the sidebar is hidden in the ☰ drawer, so upload is offered here too */}
      <div className="desk:hidden">
        <NewLectureButton block={false} />
      </div>

      {latest.length > 0 && (
        <section aria-labelledby="latest-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="latest-title" className="text-h2 font-extrabold">
              {t.home.latest}
            </h2>
            <Link to="/lectures">{t.home.seeAll}</Link>
          </div>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {latest.map((lec) => (
              <li key={lec.id}>
                <LectureCard lecture={lec} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
