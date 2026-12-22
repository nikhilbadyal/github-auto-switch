// Leaving the page, in one place so that tests can observe it.
export const navigation = {
  reload: (): void => location.reload(),
  assign: (href: string): void => location.assign(href),
  replace: (href: string): void => location.replace(href),
};
