/** A regular expression such as `/\/+$/` takes a time that grows with the square of the slashes. */
export function withoutFinalSlashes(address: string): string {
    let end = address.length;
    while (address[end - 1] === '/') end--;
    return address.slice(0, end);
}
