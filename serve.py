from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser


def main():
    parser = ArgumentParser(description="Запустить сайт курса «ИИ на практике».")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    options = parser.parse_args()

    site = Path(__file__).resolve().parent / "docs"
    handler = partial(SimpleHTTPRequestHandler, directory=str(site))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", options.port), handler)
    except OSError as error:
        parser.exit(1, f"Не удалось запустить сервер: {error}\n")

    with server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"Курс доступен по адресу {address}", flush=True)
        if not options.no_browser:
            try:
                webbrowser.open(address)
            except webbrowser.Error:
                pass
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
