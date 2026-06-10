import {
  ActionRowBuilder,
  ButtonBuilder,
  LabelBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
} from '@discordjs/builders';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { ButtonStyle, MessageFlags, TextInputStyle } from 'discord-api-types/v10';
import type { ModalSubmitInteraction } from 'discord.js';
import { DateTime } from 'luxon';

import { getGuild } from '@/db/queries/guilds.js';
import logger from '@/logger.js';
import { GuildStatus, PaymentStatus } from '@/types/index.js';
import type { TradelineWithCitizen } from '@/types/index.js';
import { pendingEmbed, warningEmbed } from '@/ui/embeds.js';
import { formatMoney, formatPaymentStatus } from '@/utils/formatters.js';

export function buildReportModal(
  tradelines: TradelineWithCitizen[],
  initialValues?: {
    tradelineId?: number;
    paymentStatus?: PaymentStatus;
    outstandingBal?: number;
    qualifiesSbb?: boolean;
  },
): ModalBuilder {
  const modal = new ModalBuilder().setCustomId('report_submit').setTitle('Submit Borrower Report');

  const tradelineSelect = new StringSelectMenuBuilder()
    .setCustomId('tradeline_select')
    .setPlaceholder('Select loan')
    .addOptions(
      tradelines.map(t => {
        const label = `${t.citizenIgn ?? `@${t.citizenUsername}`} - ${formatMoney(t.originalBal)}`;
        return new StringSelectMenuOptionBuilder()
          .setLabel(label.slice(0, 100))
          .setValue(String(t.id))
          .setDescription(
            `Tradeline #${t.id} · opened ${t.openedAt.toUTC().toFormat('yyyy-MM-dd')}`,
          )
          .setDefault(initialValues?.tradelineId === t.id);
      }),
    );

  const tradelineLabel = new LabelBuilder()
    .setLabel('Loan')
    .setStringSelectMenuComponent(tradelineSelect);

  const paymentStatusSelect = new StringSelectMenuBuilder()
    .setCustomId('payment_status')
    .setPlaceholder('Select payment status')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(formatPaymentStatus(PaymentStatus.ON_TIME))
        .setValue(PaymentStatus.ON_TIME)
        .setEmoji({ name: '🟢' })
        .setDefault(initialValues?.paymentStatus === PaymentStatus.ON_TIME),
      new StringSelectMenuOptionBuilder()
        .setLabel(formatPaymentStatus(PaymentStatus.LATE))
        .setValue(PaymentStatus.LATE)
        .setEmoji({ name: '🟡' })
        .setDefault(initialValues?.paymentStatus === PaymentStatus.LATE),
      new StringSelectMenuOptionBuilder()
        .setLabel(formatPaymentStatus(PaymentStatus.DEFAULT))
        .setValue(PaymentStatus.DEFAULT)
        .setEmoji({ name: '🔴' })
        .setDefault(initialValues?.paymentStatus === PaymentStatus.DEFAULT),
    );

  const paymentStatusLabel = new LabelBuilder()
    .setLabel('Payment Status')
    .setStringSelectMenuComponent(paymentStatusSelect);

  const outstandingBalInput = new TextInputBuilder()
    .setCustomId('outstanding_bal')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder('e.g. 12500')
    .setMinLength(1)
    .setMaxLength(12);

  if (initialValues?.outstandingBal !== undefined) {
    outstandingBalInput.setValue(String(initialValues.outstandingBal));
  }

  const outstandingBalLabel = new LabelBuilder()
    .setLabel('Outstanding Balance ($)')
    .setDescription('Total remaining balance on the loan, NOT the amount paid this month.')
    .setTextInputComponent(outstandingBalInput);

  const sbbSelect = new StringSelectMenuBuilder()
    .setCustomId('qualifies_sbb')
    .setPlaceholder('Select Yes or No')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('Yes')
        .setValue('true')
        .setEmoji({ id: '1491612422279135392' })
        .setDefault(initialValues?.qualifiesSbb === true),
      new StringSelectMenuOptionBuilder()
        .setLabel('No')
        .setValue('false')
        .setEmoji({ id: '1491612421423632585' })
        .setDefault(initialValues?.qualifiesSbb === false),
    );

  const sbbLabel = new LabelBuilder()
    .setLabel('Secure Borrower Bonus?')
    .setDescription(
      "Does the borrower's avg. monthly deposit balance equal ≥25% of their total debt load here?",
    )
    .setStringSelectMenuComponent(sbbSelect);

  modal.addLabelComponents(tradelineLabel, paymentStatusLabel, outstandingBalLabel, sbbLabel);

  return modal;
}

export class ReportSubmitModal extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.ModalSubmit });
  }

  public override parse(interaction: ModalSubmitInteraction) {
    return interaction.customId === 'report_submit' ? this.some() : this.none();
  }

  public async run(interaction: ModalSubmitInteraction): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.guildId!;
    const userId = interaction.user.id;
    const month = DateTime.utc().toFormat('yyyy-MM');

    logger.debug({ guildId, userId, month }, 'Report modal submitted');

    // Validate guild is still APPROVED
    const guild = await getGuild(guildId);
    if (guild === null || guild.status !== GuildStatus.APPROVED) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Guild Not Approved',
            'This guild is not an approved bank and cannot submit reports.',
          ),
        ],
      });
      return;
    }

    // Parse tradeline from StringSelect
    const tradelineValues = interaction.fields.getStringSelectValues('tradeline_select');
    const tradelineIdStr = tradelineValues[0];
    if (!tradelineIdStr) {
      await interaction.editReply({
        embeds: [warningEmbed('No Loan Selected', 'Please select a loan tradeline.')],
      });
      return;
    }
    const tradelineId = parseInt(tradelineIdStr, 10);

    // Parse payment_status from StringSelect
    const paymentStatusValues = interaction.fields.getStringSelectValues('payment_status');
    const paymentStatus = paymentStatusValues[0] as PaymentStatus | undefined;
    if (!paymentStatus) {
      await interaction.editReply({
        embeds: [warningEmbed('No Payment Status Selected', 'Please select a payment status.')],
      });
      return;
    }

    // Parse outstanding_bal from TextInput
    const rawBal = interaction.fields.getTextInputValue('outstanding_bal').trim();
    const outstandingBal = parseFloat(rawBal);
    if (isNaN(outstandingBal) || outstandingBal < 0 || !/^\d+(\.\d{1,2})?$/.test(rawBal)) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Invalid Outstanding Balance',
            'Outstanding balance must be a dollar amount (0 or more) with up to 2 decimal places (e.g. 1250.50 or 0).',
          ),
        ],
      });
      return;
    }

    // Parse qualifies_sbb from StringSelect
    const sbbValues = interaction.fields.getStringSelectValues('qualifies_sbb');
    const sbbValue = sbbValues[0];
    if (sbbValue === undefined) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'No Secure Borrower Bonus Selected',
            'Please select Yes or No for the Secure Borrower Bonus.',
          ),
        ],
      });
      return;
    }
    const qualifiesSbb = sbbValue === 'true';

    const paymentStatusLabel = formatPaymentStatus(paymentStatus);

    const previewEmbed = pendingEmbed('Report Preview').setDescription(
      [
        `**Tradeline ID:** \`${tradelineId}\``,
        `**Payment Status:** ${paymentStatusLabel}`,
        `**Outstanding Balance:** ${formatMoney(outstandingBal)}`,
        `**Secure Borrower Bonus:** ${qualifiesSbb ? 'Yes' : 'No'}`,
        '',
        'Review the details above and confirm submission.',
      ].join('\n'),
    );

    // Encode: report_confirm:tradelineId:status:bal:sbb:month
    const encodedData = `${tradelineId}:${paymentStatus}:${outstandingBal}:${qualifiesSbb ? '1' : '0'}:${month}`;

    const confirmButton = new ButtonBuilder()
      .setCustomId(`report_confirm:${encodedData}`)
      .setLabel('Submit')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'send', id: '1497362211985686628' });

    const editButton = new ButtonBuilder()
      .setCustomId(`report_edit:${encodedData}`)
      .setLabel('Edit')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'pencil', id: '1497362213692903434' });

    const cancelButton = new ButtonBuilder()
      .setCustomId('report_cancel')
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'x_mark', id: '1497349030210965626' });

    const buttonRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      confirmButton,
      editButton,
      cancelButton,
    );

    await interaction.editReply({ embeds: [previewEmbed], components: [buttonRow] });
  }
}
