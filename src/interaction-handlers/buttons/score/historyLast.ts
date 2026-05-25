import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import type { ButtonInteraction } from 'discord.js';

import { buildHistoryRow, renderScoreHistoryPage } from '@/ui/views/scoreHistory.js';

export const customId = 'score_history_last_';

export class ScoreHistoryLastButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId.startsWith(customId) ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    // Disable buttons immediately to prevent double-clicks; re-enabled by renderScoreHistoryPage.
    await interaction.update({ components: [buildHistoryRow('', 0, 0)] });

    // Custom ID format: score_history_last_{targetId}_{totalPages}
    const rest = interaction.customId.slice(customId.length);
    const sep = rest.lastIndexOf('_');
    const targetId = rest.slice(0, sep);
    const totalPages = parseInt(rest.slice(sep + 1), 10);

    await renderScoreHistoryPage(interaction, targetId, totalPages - 1);
  }
}
