// SPDX-License-Identifier: AGPL-3.0-or-later
// /jouer : l'adresse courte. Elle mene au cas du moment ; le lien stable
// d'un cas, celui qu'on publie, est /jouer/<slug>.
import { redirect } from "next/navigation";
import { MISSION_DU_MOMENT, cheminMission } from "@/lib/missions/catalogue";

export default function JouerPage() {
  redirect(cheminMission(MISSION_DU_MOMENT.slug));
}
