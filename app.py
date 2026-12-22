# Entry point for the Flask application.
# Run this file to start the local server. It imports the app factory from saliency_game/__init__.py.

from saliency_game import create_app


app = create_app()


# Start the local server only when Python runs this file directly.
if __name__ == "__main__":
    app.run()
