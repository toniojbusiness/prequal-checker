import { aspenwareSignup } from "./families/aspenware";

/** Saddleback Mountain's store, on Aspenware with its own Aspenware Identity sign-in (login.saddlebackmaine.com). */
export default aspenwareSignup("saddleback-signup", "Saddleback Mountain", "https://shop.saddlebackmaine.com/login", ["saddlebackmaine.com"], { identity: true });
