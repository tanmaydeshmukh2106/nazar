// Short emergency prompts for the SOS help sheet. Each list is based on the linked health-body page.
export const FIRST_AID = Object.freeze({
  fall: Object.freeze({
    title: 'Possible fall',
    steps: Object.freeze([
      'Call 112 now.',
      'Keep the child comfortable and warm.',
      'Do not try to lift the child yourself.',
    ]),
    source: Object.freeze({ name: 'NHS: Falls', url: 'https://www.nhs.uk/conditions/falls/' }),
  }),
  water: Object.freeze({
    title: 'Possible drowning',
    steps: Object.freeze([
      'Call 112 now.',
      'Rescue and remove the child from the water only if it is safe for you.',
      'Ask someone to call emergency medical services.',
      'Begin rescue breathing and CPR.',
      'Use an AED if one is available.',
    ]),
    source: Object.freeze({ name: 'American Red Cross: Water Safety', url: 'https://www.redcross.org/get-help/how-to-prepare-for-emergencies/types-of-emergencies/water-safety.html' }),
  }),
  burn: Object.freeze({
    title: 'Possible burn',
    steps: Object.freeze([
      'Call 112 now.',
      'Hold the burn under cool running water for 20 minutes.',
      'Remove nearby clothing or jewellery, but leave anything stuck to the skin.',
      'Cover the cooled burn loosely with cling film.',
    ]),
    source: Object.freeze({ name: 'NHS: Burns and scalds', url: 'https://www.nhs.uk/conditions/burns-and-scalds/' }),
  }),
  poison: Object.freeze({
    title: 'Possible poisoning',
    steps: Object.freeze([
      'Call 112 now.',
      'Start CPR if the child is unresponsive and not breathing.',
      'Put an unconscious child who is breathing in the recovery position.',
      'Keep checking breathing and keep talking to an awake child.',
      'Do not try to make the child sick.',
      'Do not give the child anything to eat or drink.',
    ]),
    source: Object.freeze({ name: 'NHS: Poisoning', url: 'https://www.nhs.uk/conditions/Poisoning/' }),
  }),
  shock: Object.freeze({
    title: 'Possible shock',
    steps: Object.freeze([
      'Call 112 now.',
      'Have the child lie flat unless an injury or breathing makes another position better.',
      'Raise the feet 6 to 12 inches if there is no sign of trauma or injury.',
      'Use the recovery position if the airway may be blocked.',
      'Cover the child with a blanket if they are cold.',
      'Do not give the child anything to eat or drink.',
    ]),
    source: Object.freeze({ name: 'American Red Cross: Shock', url: 'https://www.redcross.org/take-a-class/resources/learn-first-aid/shock' }),
  }),
  unsure: Object.freeze({
    title: 'Emergency not identified',
    steps: Object.freeze([
      'Call 112 now.',
      'Check whether the child responds and is breathing.',
      'Do not ask the child to move if a head, neck or spinal injury is suspected.',
      'Give care only within your level of training.',
      'Keep watching for changes in breathing and responsiveness.',
    ]),
    source: Object.freeze({ name: 'American Red Cross: First aid steps', url: 'https://www.redcross.org/take-a-class/first-aid/performing-first-aid/first-aid-steps' }),
  }),
});

export function firstAidFor(kind) {
  return FIRST_AID[kind] || FIRST_AID.unsure;
}
