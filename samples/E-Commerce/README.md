# E-Commerce sample

Select this folder in SystemAtlas to verify discovery from real C#, React and Angular files. The backend provides products, cart, order and account endpoints plus a background service. The React cart calls the local endpoints. The Angular component and template exercise independent static analysis of Angular event bindings.

To run the sample backend, invoke `dotnet run --project Backend --urls http://127.0.0.1:5190`. In a second terminal, install the frontend packages in `Frontend` and run `npm run dev`. The React cart opens at [127.0.0.1:5175](http://127.0.0.1:5175). SystemAtlas can scan the sample before those dependencies are installed.
